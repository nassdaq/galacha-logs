//! Flow discovery engine.
//!
//! Mines the `session_features.url_path` arrays to build a page
//! transition graph, then walks the graph to detect canonical user
//! flows (entry → steps → terminal/choke).
//!
//! Runs periodically inside the intelligence worker (every 6 hours).
//! Zero customer config required — the system learns the site's
//! structure from real traffic.

use sqlx::PgPool;
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

use crate::error::AppError;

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

    // 2. Build the transition graph in memory.
    let graph = build_transition_graph(&paths);

    // 3. Persist the transition graph.
    persist_transitions(pool, project_id, &graph).await?;

    // 4. Detect flows from the graph.
    let flows = detect_flows(&graph, &paths);

    // 5. Persist discovered flows (upsert, preserve approved/dismissed status).
    let count = persist_flows(pool, project_id, &flows).await?;

    Ok(count)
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

/// Detect flows by clustering REAL session paths — not by walking an
/// abstract graph. Groups actual user journeys, so auth redirects and
/// backward navigation are stripped by `clean_path` before clustering.
fn detect_flows(_graph: &GraphData, paths: &[Vec<String>]) -> Vec<DiscoveredFlow> {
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

        let terminal = steps.last().cloned().unwrap_or_default();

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

        // Choke: steps where dropoff exceeds the flow's average by ≥1.4×.
        let avg_drop = if dropoffs.len() <= 1 {
            0.5
        } else {
            let inner: Vec<f32> = dropoffs[..dropoffs.len() - 1]
                .iter()
                .map(|(_, r)| *r)
                .collect();
            inner.iter().sum::<f32>() / inner.len() as f32
        };
        let choke_thresh = (avg_drop * 1.4).max(0.40);
        let chokes: Vec<String> = dropoffs
            .iter()
            .filter(|(page, rate)| *rate > choke_thresh && *page != *entry)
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
