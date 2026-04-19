//! Flow discovery engine.
//!
//! Mines the `session_features.url_path` arrays to build a page
//! transition graph, then walks the graph to detect canonical user
//! flows (entry → steps → terminal/choke).
//!
//! Runs periodically inside the intelligence worker (every 6 hours).
//! Zero customer config required — the system learns the site's
//! structure from real traffic.

use serde_json::Value as JsonValue;
use sqlx::PgPool;
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

use crate::error::AppError;

use super::pages::{classify_page_intent, classify_page_type};

// ══════════════════════════════════════════════════════════════════════
// Public entry point
// ══════════════════════════════════════════════════════════════════════

/// Mine all projects that have session_features data. For each project:
///   1. Build the page transition graph from url_path arrays.
///   2. Detect canonical flows (high-traffic paths from entry to terminal).
///   3. Upsert into `page_transitions` and `discovered_intents`.
///
/// Designed to run every 6 hours. Idempotent — replaces old data each run.
pub async fn run_discovery(pool: &PgPool) -> Result<usize, AppError> {
    // Get all projects that have classified sessions.
    let project_ids: Vec<Uuid> = sqlx::query_scalar(
        "SELECT DISTINCT project_id FROM session_features",
    )
    .fetch_all(pool)
    .await?;

    let mut total_flows = 0usize;
    for project_id in &project_ids {
        match discover_project(pool, *project_id).await {
            Ok(n) => total_flows += n,
            Err(e) => tracing::warn!(%project_id, "flow discovery failed: {e:?}"),
        }
    }

    if total_flows > 0 {
        tracing::info!(
            projects = project_ids.len(),
            flows = total_flows,
            "flow discovery complete"
        );
    }
    Ok(total_flows)
}

// ══════════════════════════════════════════════════════════════════════
// Per-project discovery
// ══════════════════════════════════════════════════════════════════════

async fn discover_project(pool: &PgPool, project_id: Uuid) -> Result<usize, AppError> {
    // 1. Load all url_path arrays for this project (last 30 days).
    let paths: Vec<Vec<String>> = sqlx::query_scalar(
        r#"SELECT url_path
           FROM session_features
           WHERE project_id = $1
             AND computed_at >= NOW() - INTERVAL '30 days'
             AND array_length(url_path, 1) >= 1"#,
    )
    .bind(project_id)
    .fetch_all(pool)
    .await?;

    if paths.is_empty() {
        return Ok(0);
    }

    // 2. Build + aggregate page profiles from page_visits.
    aggregate_page_profiles(pool, project_id).await?;

    // 3. Load the computed page profiles for flow detection.
    let profiles = load_page_profiles(pool, project_id).await?;

    // 4. Build the transition graph in memory.
    let graph = build_transition_graph(&paths);

    // 5. Persist the transition graph.
    persist_transitions(pool, project_id, &graph).await?;

    // 6. Detect flows using session paths + page profiles.
    let flows = detect_flows(&graph, &paths, &profiles);

    // 7. Persist discovered flows (upsert, preserve approved/dismissed status).
    let count = persist_flows(pool, project_id, &flows).await?;

    Ok(count)
}

// ══════════════════════════════════════════════════════════════════════
// Page profile aggregation
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Clone)]
struct PageProfile {
    template: String,
    total_visits: i64,
    entry_count: i64,
    exit_count: i64,
    exit_success_count: i64,
    exit_failure_count: i64,
    avg_dwell_ms: i64,
    avg_inputs: f32,
    form_submit_rate: f32,
    error_rate: f32,
    common_input_fields: Vec<String>,
    page_type: String,
}

async fn aggregate_page_profiles(pool: &PgPool, project_id: Uuid) -> Result<(), AppError> {
    // Clear old profiles for this project, then rebuild from page_visits.
    sqlx::query("DELETE FROM page_profiles WHERE project_id = $1")
        .bind(project_id)
        .execute(pool)
        .await?;

    // Single-pass aggregation. The previous version had 3 correlated
    // subqueries that re-scanned page_visits for every template — N²
    // behaviour that blew the DB compute quota.
    //
    // New approach: ONE pre-aggregation CTE that unnests all arrays
    // and counts term frequency per (template, term) in one pass. Then
    // the main aggregate joins by template name, getting top-N terms
    // via array_agg with LIMIT inside a lateral subquery (still O(N)).
    sqlx::query(
        r#"
        WITH term_freq AS (
            SELECT template, 'input' AS kind, term, COUNT(*) AS c
            FROM page_visits, unnest(input_fields) AS term
            WHERE project_id = $1 AND input_fields <> '{}'
            GROUP BY template, term
            UNION ALL
            SELECT template, 'api', term, COUNT(*)
            FROM page_visits, unnest(api_endpoints) AS term
            WHERE project_id = $1 AND api_endpoints <> '{}'
            GROUP BY template, term
            UNION ALL
            SELECT template, 'click', term, COUNT(*)
            FROM page_visits, unnest(click_targets) AS term
            WHERE project_id = $1 AND click_targets <> '{}'
            GROUP BY template, term
        ),
        ranked AS (
            SELECT template, kind, term,
                   ROW_NUMBER() OVER (PARTITION BY template, kind ORDER BY c DESC) AS rn
            FROM term_freq
        ),
        top_terms AS (
            SELECT
                template,
                ARRAY_AGG(term) FILTER (WHERE kind = 'input' AND rn <= 10) AS input_fields,
                ARRAY_AGG(term) FILTER (WHERE kind = 'api'   AND rn <= 10) AS api_endpoints,
                ARRAY_AGG(term) FILTER (WHERE kind = 'click' AND rn <= 10) AS click_targets
            FROM ranked
            WHERE rn <= 10
            GROUP BY template
        )
        INSERT INTO page_profiles (
            project_id, template, total_visits, unique_sessions,
            entry_count, exit_count, exit_success_count, exit_failure_count,
            avg_dwell_ms, avg_clicks, avg_inputs, form_submit_rate,
            error_rate, rage_rate, api_error_rate,
            common_input_fields, common_api_endpoints, common_click_targets,
            page_type, mined_at
        )
        SELECT
            $1,
            pv.template,
            COUNT(*)::bigint,
            COUNT(DISTINCT pv.session_id)::bigint,
            COUNT(*) FILTER (WHERE pv.is_entry)::bigint,
            COUNT(*) FILTER (WHERE pv.is_exit)::bigint,
            COUNT(*) FILTER (WHERE pv.is_exit AND su.outcome = 'success')::bigint,
            COUNT(*) FILTER (WHERE pv.is_exit AND su.outcome NOT IN ('success', 'bounce'))::bigint,
            AVG(pv.dwell_ms)::bigint,
            AVG(pv.click_count)::real,
            AVG(pv.input_count)::real,
            AVG(CASE WHEN pv.form_submit THEN 1 ELSE 0 END)::real,
            AVG(CASE WHEN pv.js_error_count > 0 OR pv.api_5xx > 0 THEN 1 ELSE 0 END)::real,
            AVG(CASE WHEN pv.rage_click_count > 0 THEN 1 ELSE 0 END)::real,
            AVG(CASE WHEN pv.api_4xx > 0 OR pv.api_5xx > 0 THEN 1 ELSE 0 END)::real,
            COALESCE(tt.input_fields, '{}'),
            COALESCE(tt.api_endpoints, '{}'),
            COALESCE(tt.click_targets, '{}'),
            'unknown',
            NOW()
        FROM page_visits pv
        LEFT JOIN session_understandings su ON su.session_id = pv.session_id
        LEFT JOIN top_terms tt ON tt.template = pv.template
        WHERE pv.project_id = $1
        GROUP BY pv.template, tt.input_fields, tt.api_endpoints, tt.click_targets
        "#,
    )
    .bind(project_id)
    .execute(pool)
    .await?;

    // Now classify page types in Rust (richer logic than SQL CASE).
    let rows: Vec<(String, i64, i64, i64, i64, i64, i64, f32, f32, f32, Vec<String>)> =
        sqlx::query_as(
            r#"SELECT template, total_visits, entry_count, exit_count,
                      exit_success_count, exit_failure_count, avg_dwell_ms,
                      avg_inputs, form_submit_rate, error_rate, common_input_fields
               FROM page_profiles
               WHERE project_id = $1"#,
        )
        .bind(project_id)
        .fetch_all(pool)
        .await?;

    if rows.is_empty() {
        return Ok(());
    }

    // Pull additional aggregates needed for friction/intent computation
    // — clicks + targets, in one query.
    let extra: Vec<(String, f32, f32, f32, Vec<String>)> = sqlx::query_as(
        r#"SELECT template, avg_clicks, rage_rate, api_error_rate, common_click_targets
           FROM page_profiles WHERE project_id = $1"#,
    )
    .bind(project_id)
    .fetch_all(pool)
    .await?;
    let mut extra_map: HashMap<String, (f32, f32, f32, Vec<String>)> = HashMap::new();
    for (t, c, r, a, ct) in extra {
        extra_map.insert(t, (c, r, a, ct));
    }

    // Classify each page in Rust + compute intent + success_rate + friction.
    let mut templates: Vec<String> = Vec::with_capacity(rows.len());
    let mut page_types: Vec<&'static str> = Vec::with_capacity(rows.len());
    let mut intents: Vec<&'static str> = Vec::with_capacity(rows.len());
    let mut success_rates: Vec<f32> = Vec::with_capacity(rows.len());
    let mut friction_scores: Vec<f32> = Vec::with_capacity(rows.len());
    let mut impact_scores: Vec<f32> = Vec::with_capacity(rows.len());
    let mut friction_signals: Vec<JsonValue> = Vec::with_capacity(rows.len());

    // Minimum sample sizes — anything below is too noisy to flag.
    const MIN_VISITS_FOR_RATES: i64 = 20;
    const MIN_EXITS_FOR_DROPOFF: i64 = 10;

    for (template, visits, entries, exits, exit_succ, exit_fail, dwell, inputs, submit, errors, fields) in
        &rows
    {
        let entry_rate = *entries as f32 / (*visits).max(1) as f32;
        let exit_success_rate = *exit_succ as f32 / (*exits).max(1) as f32;
        let exit_failure_rate = *exit_fail as f32 / (*exits).max(1) as f32;
        // The KEY metric: of all visitors to this page, what % leave here?
        // This is what actually matters — not "of those who exited, what % failed"
        // (which is meaningless when only 2 people exited).
        let dropoff_rate = *exits as f32 / (*visits).max(1) as f32;
        let failed_dropoff_rate = *exit_fail as f32 / (*visits).max(1) as f32;

        let page_type = classify_page_type(
            entry_rate,
            exit_success_rate,
            exit_failure_rate,
            *dwell,
            *inputs,
            *submit,
            *errors,
            fields,
            template,
        );

        let (avg_clicks, rage_rate, api_error_rate, click_targets) = extra_map
            .get(template)
            .cloned()
            .unwrap_or((0.0, 0.0, 0.0, Vec::new()));

        let intent = classify_page_intent(
            template,
            page_type,
            *dwell,
            *inputs,
            avg_clicks,
            *submit,
            fields,
            &click_targets,
        );

        // Per-page success rate: of sessions that reached this page,
        // what fraction ended in a successful outcome (anywhere in
        // the session — not necessarily on this page itself).
        let success_rate = exit_success_rate;

        // Friction signals — only fire with sufficient sample size,
        // and only count the dropoff rate among visitors (not among exits).
        let mut signals: Vec<String> = Vec::new();
        let enough_visits = *visits >= MIN_VISITS_FOR_RATES;

        if enough_visits && rage_rate > 0.05 {
            signals.push(format!("rage_clicks_{:.0}pct", rage_rate * 100.0));
        }
        if enough_visits && api_error_rate > 0.10 {
            signals.push(format!("api_errors_{:.0}pct", api_error_rate * 100.0));
        }
        if enough_visits && *errors > 0.15 {
            signals.push(format!("js_errors_{:.0}pct", errors * 100.0));
        }
        // Dropoff: people LEAVE here at high rate, not "of those who left, X% failed".
        // Requires meaningful sample of exits AND most exits being failures.
        if *exits >= MIN_EXITS_FOR_DROPOFF
            && dropoff_rate > 0.30
            && failed_dropoff_rate > 0.20
        {
            signals.push(format!("dropoff_{:.0}pct", dropoff_rate * 100.0));
        }
        // Slow / stuck: long dwell with little interaction.
        if *dwell > 30_000 && *inputs < 0.5 && avg_clicks < 1.5 && enough_visits {
            signals.push("slow_or_stuck".to_string());
        }
        let signals_json = serde_json::to_value(&signals).unwrap_or(serde_json::json!([]));

        // Friction score: weighted by REAL signals only.
        let mut friction = 0.0_f32;
        if enough_visits {
            friction += rage_rate * 0.40;
            friction += api_error_rate * 0.30;
            friction += errors * 0.20;
            // Dropoff contributes only when it's anomalously high among visitors.
            if *exits >= MIN_EXITS_FOR_DROPOFF && failed_dropoff_rate > 0.30 {
                friction += 0.20;
            }
        }
        friction = friction.min(1.0);

        // Impact = traffic × friction. Heavy traffic + real pain = top priority.
        let impact = (*visits as f32).log10().max(0.0) * friction;

        templates.push(template.clone());
        page_types.push(page_type);
        intents.push(intent);
        success_rates.push(success_rate);
        friction_scores.push(friction);
        impact_scores.push(impact);
        friction_signals.push(signals_json);
    }

    // Batch-update all derived fields in one query.
    sqlx::query(
        r#"UPDATE page_profiles AS p
           SET page_type        = u.page_type,
               inferred_intent  = u.intent,
               success_rate     = u.success_rate,
               friction_score   = u.friction_score,
               impact_score     = u.impact_score,
               friction_signals = u.friction_signals
           FROM UNNEST(
               $2::text[], $3::text[], $4::text[],
               $5::real[], $6::real[], $7::real[], $8::jsonb[]
           ) AS u(template, page_type, intent, success_rate, friction_score, impact_score, friction_signals)
           WHERE p.project_id = $1 AND p.template = u.template"#,
    )
    .bind(project_id)
    .bind(&templates)
    .bind(&page_types)
    .bind(&intents)
    .bind(&success_rates)
    .bind(&friction_scores)
    .bind(&impact_scores)
    .bind(&friction_signals)
    .execute(pool)
    .await?;

    Ok(())
}

async fn load_page_profiles(
    pool: &PgPool,
    project_id: Uuid,
) -> Result<HashMap<String, PageProfile>, AppError> {
    let rows: Vec<(String, i64, i64, i64, i64, i64, i64, f32, f32, f32, Vec<String>, String)> =
        sqlx::query_as(
            r#"SELECT template, total_visits, entry_count, exit_count,
                      exit_success_count, exit_failure_count, avg_dwell_ms,
                      avg_inputs, form_submit_rate, error_rate,
                      common_input_fields, page_type
               FROM page_profiles
               WHERE project_id = $1"#,
        )
        .bind(project_id)
        .fetch_all(pool)
        .await?;

    let mut map = HashMap::new();
    for r in rows {
        map.insert(
            r.0.clone(),
            PageProfile {
                template: r.0,
                total_visits: r.1,
                entry_count: r.2,
                exit_count: r.3,
                exit_success_count: r.4,
                exit_failure_count: r.5,
                avg_dwell_ms: r.6,
                avg_inputs: r.7,
                form_submit_rate: r.8,
                error_rate: r.9,
                common_input_fields: r.10,
                page_type: r.11,
            },
        );
    }
    Ok(map)
}

// ══════════════════════════════════════════════════════════════════════
// Transition graph
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Clone, Default)]
struct TransitionEdge {
    count: u64,
    total_dwell_ms: u64,
    dwell_samples: u64,
}

type Graph = HashMap<String, HashMap<String, TransitionEdge>>;

/// Count of sessions that visited each template.
type PageCounts = HashMap<String, u64>;

/// Count of sessions that ENDED on each template (last page in url_path).
type ExitCounts = HashMap<String, u64>;

fn build_transition_graph(paths: &[Vec<String>]) -> GraphData {
    let mut edges: Graph = HashMap::new();
    let mut page_counts: PageCounts = HashMap::new();
    let mut exit_counts: ExitCounts = HashMap::new();
    let mut entry_counts: PageCounts = HashMap::new();

    for path in paths {
        if path.is_empty() {
            continue;
        }

        // Entry page
        *entry_counts.entry(path[0].clone()).or_default() += 1;

        // Exit page (last in the array)
        if let Some(last) = path.last() {
            *exit_counts.entry(last.clone()).or_default() += 1;
        }

        // FORWARD-ONLY transitions: for each session, only count the
        // first visit to each page. If the user goes /dashboard → /login
        // → /dashboard, we count /dashboard→/login but NOT the return.
        // This prevents backward edges from polluting the flow graph.
        let mut visited_in_session: HashSet<String> = HashSet::new();

        // Deduplicate consecutive identical pages (SPA re-renders).
        let deduped: Vec<&String> = path
            .iter()
            .enumerate()
            .filter(|(i, p)| *i == 0 || path.get(i.wrapping_sub(1)) != Some(*p))
            .map(|(_, p)| p)
            .collect();

        for (i, page) in deduped.iter().enumerate() {
            *page_counts.entry((*page).clone()).or_default() += 1;

            if i + 1 < deduped.len() {
                let next = deduped[i + 1];
                // Only count this edge if `next` hasn't been visited yet
                // in THIS session — that's a forward transition.
                if !visited_in_session.contains(next.as_str()) {
                    let edge = edges
                        .entry((*page).clone())
                        .or_default()
                        .entry(next.clone())
                        .or_default();
                    edge.count += 1;
                }
            }
            visited_in_session.insert((*page).clone());
        }
    }

    GraphData {
        edges,
        page_counts,
        exit_counts,
        entry_counts,
        total_sessions: paths.len() as u64,
    }
}

#[derive(Debug)]
struct GraphData {
    edges: Graph,
    page_counts: PageCounts,
    exit_counts: ExitCounts,
    entry_counts: PageCounts,
    total_sessions: u64,
}

// ══════════════════════════════════════════════════════════════════════
// Flow detection
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Clone)]
struct DiscoveredFlow {
    name: String,
    entry: String,
    steps: Vec<String>,
    terminals: Vec<String>,
    chokes: Vec<String>,
    volume: u64,
    conversion_rate: f32,
    avg_steps: usize,
    dropoff_rates: Vec<(String, f32)>,
}

/// Detect flows by clustering REAL session paths, informed by what each
/// page actually IS (auth, form, completion, etc.) from `page_profiles`.
///
/// Entry points = pages typed as "auth" or "landing".
/// Terminals = pages typed as "completion" or "workspace".
/// Choke = pages typed as "error_prone" or "verification" with high dropoff.
fn detect_flows(
    _graph: &GraphData,
    paths: &[Vec<String>],
    profiles: &HashMap<String, PageProfile>,
) -> Vec<DiscoveredFlow> {
    // 1. Clean paths: dedup consecutive pages + strip bounce-backs (A→B→A).
    let cleaned: Vec<Vec<String>> = paths
        .iter()
        .map(|p| clean_path(p))
        .filter(|p| p.len() >= 2) // only multi-page sessions are flows
        .collect();

    if cleaned.is_empty() {
        return Vec::new();
    }

    // 2. Group by entry page.
    let mut by_entry: HashMap<String, Vec<&Vec<String>>> = HashMap::new();
    for path in &cleaned {
        by_entry.entry(path[0].clone()).or_default().push(path);
    }

    // 3. For each entry with enough volume, extract the golden path.
    let min_volume = (cleaned.len() as f64 * 0.01).max(5.0) as usize;
    let mut flows: Vec<DiscoveredFlow> = Vec::new();

    for (entry, sessions) in &by_entry {
        if sessions.len() < min_volume {
            continue;
        }

        // Golden path: at each depth, pick the most common next page among
        // sessions that are still "alive" (reached the current step).
        let mut steps: Vec<String> = vec![entry.clone()];
        let mut alive: Vec<&&Vec<String>> = sessions.iter().collect();

        for depth in 0..5 {
            let mut next_counts: HashMap<&str, usize> = HashMap::new();
            for s in &alive {
                if let Some(page) = s.get(depth + 1) {
                    *next_counts.entry(page.as_str()).or_default() += 1;
                }
            }

            let mut candidates: Vec<(&&str, &usize)> = next_counts.iter().collect();
            candidates.sort_by(|a, b| b.1.cmp(a.1));

            let threshold = (alive.len() as f64 * 0.15).max(3.0) as usize;
            if let Some((winner, count)) = candidates.first() {
                if **count >= threshold {
                    let w = winner.to_string();
                    steps.push(w.clone());
                    alive = alive
                        .into_iter()
                        .filter(|s| s.get(depth + 1).map(|p| p.as_str()) == Some(&w))
                        .collect();
                } else {
                    break;
                }
            } else {
                break;
            }
        }

        if steps.len() < 2 {
            continue;
        }

        // Terminal: prefer the deepest step that is typed as "completion"
        // or "workspace" in page_profiles. Fall back to the last step.
        let terminal = steps
            .iter()
            .rev()
            .find(|s| {
                profiles
                    .get(s.as_str())
                    .map(|p| p.page_type == "completion" || p.page_type == "workspace")
                    .unwrap_or(false)
            })
            .cloned()
            .unwrap_or_else(|| steps.last().cloned().unwrap_or_default());

        // Conversion: % of entry sessions reaching the terminal.
        let conv = sessions
            .iter()
            .filter(|s| s.iter().any(|p| *p == terminal))
            .count() as f32
            / sessions.len() as f32;

        // Avg steps (already multi-page since cleaned).
        let avg_steps = sessions.iter().map(|s| s.len()).sum::<usize>() / sessions.len();

        // Per-step dropoff.
        let mut dropoffs: Vec<(String, f32)> = Vec::new();
        for i in 0..steps.len() {
            let reached = sessions
                .iter()
                .filter(|s| s.len() > i && s[i] == steps[i])
                .count();
            let next_reached = if i + 1 < steps.len() {
                sessions
                    .iter()
                    .filter(|s| s.len() > i + 1 && s[i] == steps[i] && s[i + 1] == steps[i + 1])
                    .count()
            } else {
                0
            };
            let drop_rate = if reached > 0 && i + 1 < steps.len() {
                1.0 - (next_reached as f32 / reached as f32)
            } else {
                0.0
            };
            dropoffs.push((steps[i].clone(), drop_rate));
        }

        // Choke detection: combines statistical (dropoff > avg) with
        // semantic (page typed as error_prone or verification gate).
        let avg_drop = if dropoffs.len() <= 1 {
            0.5
        } else {
            let inner: Vec<f32> = dropoffs[..dropoffs.len() - 1]
                .iter()
                .map(|(_, r)| *r)
                .collect();
            inner.iter().sum::<f32>() / inner.len() as f32
        };
        let stat_thresh = (avg_drop * 1.4).max(0.40);
        let chokes: Vec<String> = dropoffs
            .iter()
            .filter(|(page, rate)| {
                if *page == *entry {
                    return false;
                }
                // Statistical choke: dropoff > threshold.
                if *rate > stat_thresh {
                    return true;
                }
                // Semantic choke: page is typed as error_prone or verification.
                if let Some(prof) = profiles.get(page.as_str()) {
                    if (prof.page_type == "error_prone" || prof.page_type == "verification")
                        && *rate > 0.30
                    {
                        return true;
                    }
                }
                false
            })
            .map(|(page, _)| page.clone())
            .collect();

        let name = generate_flow_name(&steps);

        flows.push(DiscoveredFlow {
            name,
            entry: entry.clone(),
            steps,
            terminals: if terminal.is_empty() {
                vec![]
            } else {
                vec![terminal]
            },
            chokes,
            volume: sessions.len() as u64,
            conversion_rate: conv,
            avg_steps,
            dropoff_rates: dropoffs,
        });
    }

    flows.sort_by(|a, b| b.volume.cmp(&a.volume));
    flows.truncate(8);
    flows
}

/// Clean a raw url_path for flow detection:
///   - Dedup consecutive identical pages (SPA re-renders).
///   - Remove bounce-back patterns (A→B→A) — almost always auth redirects
///     like /dashboard → /login → /dashboard.
fn clean_path(raw: &[String]) -> Vec<String> {
    if raw.is_empty() {
        return Vec::new();
    }

    // Phase 1: dedup consecutive identical pages.
    let mut deduped: Vec<&str> = Vec::with_capacity(raw.len());
    for page in raw {
        if deduped.last().copied() != Some(page.as_str()) {
            deduped.push(page.as_str());
        }
    }

    // Phase 2: strip bounce-backs (A→B→A).
    let mut cleaned: Vec<String> = Vec::with_capacity(deduped.len());
    let mut i = 0;
    while i < deduped.len() {
        if i + 2 < deduped.len() && deduped[i] == deduped[i + 2] {
            // A→B→A detected — keep A, skip B and the return.
            cleaned.push(deduped[i].to_string());
            i += 3;
        } else {
            cleaned.push(deduped[i].to_string());
            i += 1;
        }
    }

    cleaned
}

/// Generate a human-readable name from the flow's primary pages.
fn generate_flow_name(steps: &[String]) -> String {
    if steps.is_empty() {
        return "unknown_flow".to_string();
    }

    // Extract the most meaningful path segment from the first and last step.
    let first = extract_key_segment(&steps[0]);
    let last = if steps.len() > 1 {
        extract_key_segment(steps.last().unwrap())
    } else {
        String::new()
    };

    if last.is_empty() || first == last {
        format!("{first}_flow")
    } else {
        format!("{first}_to_{last}")
    }
}

/// Pull the most meaningful URL segment from a template path.
/// "/dashboard/settings/save" → "settings"
/// "/checkout/pay" → "checkout"
/// "/" → "home"
fn extract_key_segment(template: &str) -> String {
    // Strip scheme + host if present.
    let path = if let Some(idx) = template.find("://") {
        let rest = &template[idx + 3..];
        match rest.find('/') {
            Some(i) => &rest[i..],
            None => "/",
        }
    } else {
        template
    };

    let segments: Vec<&str> = path
        .split('/')
        .filter(|s| !s.is_empty() && !s.starts_with(':'))
        .collect();

    if segments.is_empty() {
        return "home".to_string();
    }

    // Pick the first "meaningful" segment (skip generic ones like "api", "v1", "app").
    let generic = ["api", "v1", "v2", "app", "dashboard", "www"];
    for seg in &segments {
        if !generic.contains(seg) {
            return seg
                .to_string()
                .replace('-', "_")
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
                .collect();
        }
    }

    // If everything is "generic", use the last segment.
    segments
        .last()
        .unwrap()
        .to_string()
        .replace('-', "_")
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_')
        .collect()
}

// ══════════════════════════════════════════════════════════════════════
// Persistence
// ══════════════════════════════════════════════════════════════════════

async fn persist_transitions(
    pool: &PgPool,
    project_id: Uuid,
    graph: &GraphData,
) -> Result<(), AppError> {
    // Clear old transitions for this project.
    sqlx::query("DELETE FROM page_transitions WHERE project_id = $1")
        .bind(project_id)
        .execute(pool)
        .await?;

    for (from, targets) in &graph.edges {
        let page_visits = graph.page_counts.get(from).copied().unwrap_or(0) as i64;
        let exits = graph.exit_counts.get(from).copied().unwrap_or(0) as i64;

        for (to, edge) in targets {
            sqlx::query(
                r#"INSERT INTO page_transitions
                     (project_id, from_template, to_template, transition_count,
                      avg_dwell_ms, dropoff_count, total_from_count)
                   VALUES ($1, $2, $3, $4, $5, $6, $7)"#,
            )
            .bind(project_id)
            .bind(from)
            .bind(to)
            .bind(edge.count as i64)
            .bind(if edge.dwell_samples > 0 {
                (edge.total_dwell_ms / edge.dwell_samples) as i64
            } else {
                0i64
            })
            .bind(exits)
            .bind(page_visits)
            .execute(pool)
            .await?;
        }
    }

    Ok(())
}

async fn persist_flows(
    pool: &PgPool,
    project_id: Uuid,
    flows: &[DiscoveredFlow],
) -> Result<usize, AppError> {
    let mut count = 0usize;

    for flow in flows {
        let dropoff_json = serde_json::json!(
            flow.dropoff_rates
                .iter()
                .map(|(step, rate)| serde_json::json!({"step": step, "rate": rate}))
                .collect::<Vec<_>>()
        );

        // Upsert: preserve status if the flow was already approved/dismissed.
        let result = sqlx::query(
            r#"INSERT INTO discovered_intents
                 (project_id, name, entry_templates, steps, terminal_templates,
                  choke_templates, volume_weekly, conversion_rate, avg_steps,
                  dropoff_rates, status, discovered_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'suggested', NOW())
               ON CONFLICT (project_id, name) DO UPDATE SET
                 entry_templates = EXCLUDED.entry_templates,
                 steps = EXCLUDED.steps,
                 terminal_templates = EXCLUDED.terminal_templates,
                 choke_templates = EXCLUDED.choke_templates,
                 volume_weekly = EXCLUDED.volume_weekly,
                 conversion_rate = EXCLUDED.conversion_rate,
                 avg_steps = EXCLUDED.avg_steps,
                 dropoff_rates = EXCLUDED.dropoff_rates,
                 discovered_at = NOW()
                 -- DO NOT overwrite status — preserve approved/dismissed
               WHERE discovered_intents.status = 'suggested'"#,
        )
        .bind(project_id)
        .bind(&flow.name)
        .bind(&[flow.entry.clone()])
        .bind(&flow.steps)
        .bind(&flow.terminals)
        .bind(&flow.chokes)
        .bind(flow.volume as i64)
        .bind(flow.conversion_rate)
        .bind(flow.avg_steps as i32)
        .bind(&dropoff_json)
        .execute(pool)
        .await?;

        if result.rows_affected() > 0 {
            count += 1;
        }
    }

    Ok(count)
}
