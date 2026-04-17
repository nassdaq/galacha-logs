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

        // Pairwise transitions + page visit counts
        for (i, page) in path.iter().enumerate() {
            *page_counts.entry(page.clone()).or_default() += 1;

            if i + 1 < path.len() {
                let next = &path[i + 1];
                let edge = edges
                    .entry(page.clone())
                    .or_default()
                    .entry(next.clone())
                    .or_default();
                edge.count += 1;
            }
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

fn detect_flows(graph: &GraphData, paths: &[Vec<String>]) -> Vec<DiscoveredFlow> {
    let mut flows: Vec<DiscoveredFlow> = Vec::new();

    // Find entry points: pages that appear FIRST in many sessions.
    // Threshold: at least 2% of total sessions OR 10 sessions.
    let entry_threshold = (graph.total_sessions as f64 * 0.02).max(10.0) as u64;
    let mut entries: Vec<(&String, &u64)> = graph
        .entry_counts
        .iter()
        .filter(|(_, c)| **c >= entry_threshold)
        .collect();
    entries.sort_by(|a, b| b.1.cmp(a.1));

    // For each entry point, walk the highest-traffic path forward.
    let mut seen_paths: HashSet<String> = HashSet::new();
    for (entry, entry_vol) in entries.iter().take(15) {
        let (steps, terminals, chokes, dropoffs) =
            walk_flow(graph, entry, 12);

        if steps.len() < 2 {
            continue;
        }

        // Deduplicate: if this path's key is already seen, skip.
        let path_key = steps.join(" → ");
        if seen_paths.contains(&path_key) {
            continue;
        }
        seen_paths.insert(path_key);

        // Name the flow from its primary pages.
        let name = generate_flow_name(&steps);

        // Conversion rate: what % of sessions entering this flow reach a terminal.
        let terminal_set: HashSet<&str> = terminals.iter().map(|s| s.as_str()).collect();
        let conv_sessions = paths
            .iter()
            .filter(|p| {
                !p.is_empty()
                    && p[0] == **entry
                    && p.iter().any(|page| terminal_set.contains(page.as_str()))
            })
            .count() as f32;
        let conversion_rate = if **entry_vol > 0 {
            conv_sessions / **entry_vol as f32
        } else {
            0.0
        };

        // Average steps for sessions starting at this entry.
        let entry_sessions: Vec<&Vec<String>> = paths
            .iter()
            .filter(|p| !p.is_empty() && p[0] == **entry)
            .collect();
        let avg_steps = if entry_sessions.is_empty() {
            steps.len()
        } else {
            entry_sessions.iter().map(|p| p.len()).sum::<usize>() / entry_sessions.len()
        };

        flows.push(DiscoveredFlow {
            name,
            entry: entry.to_string(),
            steps,
            terminals,
            chokes,
            volume: **entry_vol,
            conversion_rate,
            avg_steps,
            dropoff_rates: dropoffs,
        });
    }

    // Sort by volume descending.
    flows.sort_by(|a, b| b.volume.cmp(&a.volume));
    flows.truncate(10);
    flows
}

/// Walk the transition graph from an entry, following the highest-weight
/// edge at each step. Stops when no more edges or max_depth reached.
///
/// Returns: (steps, terminals, chokes, per_step_dropoff).
fn walk_flow(
    graph: &GraphData,
    entry: &str,
    max_depth: usize,
) -> (Vec<String>, Vec<String>, Vec<String>, Vec<(String, f32)>) {
    let mut steps: Vec<String> = vec![entry.to_string()];
    let mut chokes: Vec<String> = Vec::new();
    let mut terminals: Vec<String> = Vec::new();
    let mut dropoffs: Vec<(String, f32)> = Vec::new();
    let mut visited: HashSet<String> = HashSet::new();
    visited.insert(entry.to_string());

    let mut current = entry.to_string();

    for _ in 0..max_depth {
        let outgoing = match graph.edges.get(&current) {
            Some(e) if !e.is_empty() => e,
            _ => {
                // Dead end — this is a terminal page.
                terminals.push(current.clone());
                break;
            }
        };

        // Calculate dropoff at current page.
        let page_visits = graph.page_counts.get(&current).copied().unwrap_or(1);
        let exits_here = graph.exit_counts.get(&current).copied().unwrap_or(0);
        let dropoff_rate = exits_here as f32 / page_visits as f32;
        dropoffs.push((current.clone(), dropoff_rate));

        // Choke point: >25% of visitors to this page exit here.
        if dropoff_rate > 0.25 && page_visits >= 5 {
            chokes.push(current.clone());
        }

        // Follow the highest-weight outgoing edge that hasn't been visited.
        let mut next_candidates: Vec<(&String, &TransitionEdge)> =
            outgoing.iter().filter(|(k, _)| !visited.contains(*k)).collect();
        next_candidates.sort_by(|a, b| b.1.count.cmp(&a.1.count));

        if let Some((next_page, _)) = next_candidates.first() {
            visited.insert(next_page.to_string());
            steps.push(next_page.to_string());
            current = next_page.to_string();
        } else {
            // All outgoing edges lead to already-visited pages — loop detected.
            terminals.push(current.clone());
            break;
        }
    }

    // If we ran out of depth, mark the last page as terminal.
    if terminals.is_empty() {
        if let Some(last) = steps.last() {
            terminals.push(last.clone());
        }
    }

    (steps, terminals, chokes, dropoffs)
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
