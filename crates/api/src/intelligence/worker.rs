//! Intelligence worker — background tokio task.
//!
//! Every [`TICK_SECS`] seconds, scans for sessions that are:
//!   * visible (have userAgent or platform in metadata)
//!   * at least [`MIN_AGE_SECS`] old (so the session has settled)
//!   * not yet processed (`understanding_status IS NULL`)
//!
//! Runs the pipeline on up to [`BATCH_SIZE`] per tick. Failures are logged
//! and the session is marked `failed` so we don't retry forever.

use std::sync::Arc;
use std::time::Duration;

use sqlx::PgPool;

use crate::storage::Storage;

use super::discovery;
use super::llm::LlmBackend;
use super::persist::mark_status;
use super::pipeline::{
    backfill_missing_narratives, pick_pending_sessions, run_for_session,
};

const TICK_SECS: u64 = 60;
const MIN_AGE_SECS: i64 = 300; // 5 min: session has to be at least this old

// Sessions processed per tick. Kept small on purpose: each session
// allocates up to a few hundred MB of serde_json::Value while the trace
// is extracted, and glibc malloc is reluctant to return those pages to
// the OS once freed. A small batch keeps worst-case RSS bounded.
const BATCH_SIZE: i64 = 10;

/// Buckets backfilled per tick when the LLM is enabled but existing
/// buckets lack a narrative (e.g. data collected before the key was
/// configured). Each backfill reloads one session's worth of chunks, so
/// we stay conservative.
const BACKFILL_BUCKETS_PER_TICK: i64 = 3;

/// How often (in ticks) to run the flow discovery job.
/// 360 ticks × 60s = 6 hours.
const DISCOVERY_INTERVAL_TICKS: u64 = 360;

/// Spawn the worker loop. Runs for the lifetime of the process.
pub fn spawn(pool: PgPool, storage: Arc<Storage>, llm: LlmBackend) {
    tokio::spawn(async move {
        tracing::info!(
            llm_enabled = llm.enabled(),
            "intelligence worker started (tick={TICK_SECS}s, batch={BATCH_SIZE})"
        );

        let mut tick_count: u64 = 0;

        loop {
            tokio::time::sleep(Duration::from_secs(TICK_SECS)).await;
            tick_count += 1;

            match pick_pending_sessions(&pool, BATCH_SIZE, MIN_AGE_SECS).await {
                Ok(sessions) if sessions.is_empty() => {
                    // nothing to do
                }
                Ok(sessions) => {
                    let count = sessions.len();
                    tracing::info!("intelligence worker: picked {count} pending sessions");

                    for (session_id, project_id) in sessions {
                        match run_for_session(&pool, &storage, &llm, project_id, session_id).await
                        {
                            Ok(()) => {}
                            Err(e) => {
                                tracing::error!(
                                    %session_id,
                                    "intelligence pipeline failed: {e:?}"
                                );
                                let _ = mark_status(&pool, session_id, "failed").await;
                            }
                        }
                    }
                }
                Err(e) => {
                    tracing::error!("intelligence worker: pick_pending failed: {e:?}");
                }
            }

            // LLM backfill — buckets that exist without a narrative.
            if llm.enabled() {
                if let Err(e) =
                    backfill_missing_narratives(&pool, &storage, &llm, BACKFILL_BUCKETS_PER_TICK).await
                {
                    tracing::warn!("intelligence worker: backfill failed: {e:?}");
                }
            }

            // Flow discovery — mine session url_path arrays to auto-detect
            // site flows. Runs every DISCOVERY_INTERVAL_TICKS (6 hours) or
            // on the very first tick (so new deploys get immediate results).
            if tick_count == 1 || tick_count % DISCOVERY_INTERVAL_TICKS == 0 {
                match discovery::run_discovery(&pool).await {
                    Ok(n) if n > 0 => tracing::info!("flow discovery: found {n} flows"),
                    Err(e) => tracing::warn!("flow discovery failed: {e:?}"),
                    _ => {}
                }
            }
        }
    });
}
