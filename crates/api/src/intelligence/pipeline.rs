//! Pipeline orchestrator.
//!
//! For a single session:
//!   1. Load per-project intent config (or default).
//!   2. Read all gzipped event chunks for the session directory from storage.
//!   3. Decompress + parse each chunk as a JSON array of events.
//!   4. Concatenate into one raw event stream.
//!   5. Run trace → features → classify → persist.
//!   6. Upsert bucket aggregate and mark session status = 'done'.
//!
//! The pipeline is idempotent. Re-running updates rows in place; bucket
//! counts are not decremented for previous runs — v1 accepts a small
//! accounting drift on reprocessing. Extractor/classifier versions are
//! bumped on upsert so we can detect stale rows later.

use serde_json::Value;
use sqlx::PgPool;
use std::io::Read;
use std::sync::Arc;
use uuid::Uuid;

use crate::error::AppError;
use crate::storage::{Storage, StorageBackend};

use super::classify::classify;
use super::features::extract_features;
use super::llm::{maybe_generate_bucket_llm, LlmBackend};
use super::pages::extract_page_visits;
use super::persist::{
    load_intent_config, mark_status, persist_features, persist_page_visits, persist_understanding,
    upsert_bucket,
};
use super::trace::{extract_trace, TraceConfig};

/// Orchestrate the full pipeline for a single session.
///
/// Memory discipline matters here — big sessions can parse into hundreds
/// of megabytes of `Vec<Value>`, so we drop the raw events as soon as
/// the trace is extracted.
pub async fn run_for_session(
    pool: &PgPool,
    storage: &Arc<Storage>,
    llm: &LlmBackend,
    project_id: Uuid,
    session_id: Uuid,
) -> Result<(), AppError> {
    let intent_config = load_intent_config(pool, project_id).await?;

    let events = load_session_events(storage, project_id, session_id).await?;
    if events.is_empty() {
        tracing::warn!(%session_id, "no events parsed for session — marking as failed");
        mark_status(pool, session_id, "failed").await?;
        return Ok(());
    }

    // Scope events to a block so they're dropped immediately after the
    // trace is built. Keeps the hot path peak memory to ~1 session worth,
    // not 1 session + 1 persistence + 1 LLM call.
    let trace = {
        let t = extract_trace(&events, &TraceConfig::default());
        drop(events);
        t
    };
    let features = extract_features(&trace);
    let understanding = classify(&features, &intent_config);

    // Per-page feature extraction — segments the trace between Nav events.
    let page_visits = extract_page_visits(&trace);

    persist_features(pool, session_id, project_id, &features).await?;
    persist_understanding(pool, session_id, project_id, &understanding).await?;
    persist_page_visits(pool, session_id, project_id, &page_visits).await?;
    upsert_bucket(
        pool,
        project_id,
        session_id,
        &understanding,
        &features.device_class,
        &features.network_quality,
    )
    .await?;

    // Best-effort: cache an LLM narrative for this bucket if we don't
    // already have one. Never fails the pipeline on LLM errors.
    maybe_generate_bucket_llm(pool, llm, project_id, &trace, &features, &understanding).await;

    mark_status(pool, session_id, "done").await?;

    tracing::info!(
        %session_id,
        intent = %understanding.intent_label,
        outcome = ?understanding.outcome,
        bucket = %understanding.bucket_fingerprint,
        steps = trace.stats.kept_step_count,
        "intelligence pipeline complete"
    );

    Ok(())
}

fn decompress_chunk(chunk: &[u8]) -> Result<Vec<u8>, AppError> {
    use flate2::read::GzDecoder;
    let mut decoder = GzDecoder::new(chunk);
    let mut out = Vec::with_capacity(chunk.len() * 4);
    decoder
        .read_to_end(&mut out)
        .map_err(|e| AppError::Internal(format!("chunk gunzip failed: {e}")))?;
    Ok(out)
}

/// Load + decompress + parse all events for one session. Used by both the
/// normal pipeline and the backfill/regenerate paths.
///
/// Streams chunks out of the returned Vec so each compressed chunk is
/// dropped as soon as its events are extended into the output. Peak
/// memory is events ≈ 1× + chunk ≈ 1 at any point, not chunks ≈ N + events
/// ≈ 1 as the old `.iter()` version was.
async fn load_session_events(
    storage: &Arc<Storage>,
    project_id: Uuid,
    session_id: Uuid,
) -> Result<Vec<Value>, AppError> {
    let session_dir = format!("{}/{}", project_id, session_id);
    let chunks = storage.read_all_chunks(&session_dir).await?;
    if chunks.is_empty() {
        return Ok(Vec::new());
    }
    let expected = chunks.iter().map(|c| c.len() / 40).sum::<usize>();
    let mut events: Vec<Value> = Vec::with_capacity(expected);

    for (idx, chunk) in chunks.into_iter().enumerate() {
        match decompress_chunk(&chunk) {
            Ok(json_bytes) => {
                // Drop the compressed chunk as soon as we've decompressed.
                drop(chunk);
                match serde_json::from_slice::<Vec<Value>>(&json_bytes) {
                    Ok(batch) => events.extend(batch),
                    Err(e) => tracing::warn!(
                        %session_id,
                        chunk_idx = idx,
                        "chunk parse failed: {e:?}"
                    ),
                }
                // json_bytes drops here when it leaves this match arm.
            }
            Err(e) => tracing::warn!(
                %session_id,
                chunk_idx = idx,
                "chunk decompress failed: {e:?}"
            ),
        }
    }
    Ok(events)
}

/// Rerun trace → features → classify for one session, *without* persisting
/// to session_features/session_understandings, and force-generate the LLM
/// narrative for its bucket. Used by:
///
///   1. Worker backfill — buckets that existed before the LLM key was set
///      and therefore never got a narrative cached.
///   2. Manual regenerate button — user hits a "Generate AI analysis"
///      button on the bucket detail page.
pub async fn regenerate_bucket_narrative(
    pool: &PgPool,
    storage: &Arc<Storage>,
    llm: &LlmBackend,
    project_id: Uuid,
    session_id: Uuid,
) -> Result<(), AppError> {
    if !llm.enabled() {
        return Err(AppError::BadRequest(
            "LLM backend is not configured — set DEEPSEEK_API_KEY or OPENAI_API_KEY".to_string(),
        ));
    }

    let intent_config = load_intent_config(pool, project_id).await?;
    let events = load_session_events(storage, project_id, session_id).await?;
    if events.is_empty() {
        return Err(AppError::NotFound(
            "no stored events for representative session".to_string(),
        ));
    }

    let trace = extract_trace(&events, &TraceConfig::default());
    let features = extract_features(&trace);
    let understanding = classify(&features, &intent_config);

    // Clear any stale narrative on this bucket so maybe_generate… regenerates.
    sqlx::query(
        "UPDATE session_buckets
         SET llm_narrative = NULL,
             llm_hypothesis = NULL,
             llm_recommended_fix = NULL,
             llm_model = NULL,
             llm_generated_at = NULL,
             llm_tokens_in = NULL,
             llm_tokens_out = NULL
         WHERE project_id = $1 AND bucket_fingerprint = $2",
    )
    .bind(project_id)
    .bind(&understanding.bucket_fingerprint)
    .execute(pool)
    .await?;

    maybe_generate_bucket_llm(pool, llm, project_id, &trace, &features, &understanding).await;

    Ok(())
}

/// Find buckets that have sessions but no LLM narrative, and generate
/// narratives for up to `limit` of them using each bucket's representative
/// session. Safe to call repeatedly — skips buckets already covered.
///
/// Runs opportunistically from the worker loop so existing data fills in
/// without user intervention once the LLM key is configured.
pub async fn backfill_missing_narratives(
    pool: &PgPool,
    storage: &Arc<Storage>,
    llm: &LlmBackend,
    limit: i64,
) -> Result<usize, AppError> {
    if !llm.enabled() {
        return Ok(0);
    }

    let rows: Vec<(Uuid, Uuid)> = sqlx::query_as(
        r#"
        SELECT b.project_id, b.representative_session_id
        FROM session_buckets b
        WHERE b.llm_narrative IS NULL
          AND b.representative_session_id IS NOT NULL
          AND b.sample_size > 0
        ORDER BY b.sample_size DESC, b.last_seen_at DESC
        LIMIT $1
        "#,
    )
    .bind(limit)
    .fetch_all(pool)
    .await?;

    if rows.is_empty() {
        return Ok(0);
    }

    let mut done = 0usize;
    for (project_id, session_id) in rows {
        match regenerate_bucket_narrative(pool, storage, llm, project_id, session_id).await {
            Ok(()) => done += 1,
            Err(e) => tracing::warn!(
                %project_id,
                %session_id,
                "llm backfill failed: {e:?}"
            ),
        }
    }

    if done > 0 {
        tracing::info!("llm backfill generated narratives for {done} bucket(s)");
    }

    Ok(done)
}

/// Scan for sessions that need processing and pick up to `limit` of them.
pub async fn pick_pending_sessions(
    pool: &PgPool,
    limit: i64,
    min_age_seconds: i64,
) -> Result<Vec<(Uuid, Uuid)>, AppError> {
    let rows: Vec<(Uuid, Uuid)> = sqlx::query_as(
        r#"
        SELECT id, project_id
        FROM sessions
        WHERE understanding_status IS NULL
          AND created_at < NOW() - ($2::bigint || ' seconds')::interval
          AND (metadata->>'userAgent' IS NOT NULL OR metadata->>'platform' IS NOT NULL)
        ORDER BY created_at DESC
        LIMIT $1
        "#,
    )
    .bind(limit)
    .bind(min_age_seconds)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}
