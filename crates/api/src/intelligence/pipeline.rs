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
use super::persist::{
    load_intent_config, mark_status, persist_features, persist_understanding, upsert_bucket,
};
use super::trace::{extract_trace, TraceConfig};

/// Orchestrate the full pipeline for a single session.
pub async fn run_for_session(
    pool: &PgPool,
    storage: &Arc<Storage>,
    llm: &LlmBackend,
    project_id: Uuid,
    session_id: Uuid,
) -> Result<(), AppError> {
    // 1. Load project intent config (empty default if none set)
    let intent_config = load_intent_config(pool, project_id).await?;

    // 2. Read all storage chunks for this session directory
    let session_dir = format!("{}/{}", project_id, session_id);
    let chunks = storage.read_all_chunks(&session_dir).await?;

    if chunks.is_empty() {
        tracing::warn!(%session_id, "no storage chunks for session — marking as failed");
        mark_status(pool, session_id, "failed").await?;
        return Ok(());
    }

    // 3. Decompress + parse each chunk, then flatten
    let mut events: Vec<Value> = Vec::new();
    for (idx, chunk) in chunks.iter().enumerate() {
        match decompress_chunk(chunk) {
            Ok(json_bytes) => match serde_json::from_slice::<Vec<Value>>(&json_bytes) {
                Ok(batch) => events.extend(batch),
                Err(e) => tracing::warn!(%session_id, chunk_idx = idx, "chunk parse failed: {e:?}"),
            },
            Err(e) => tracing::warn!(%session_id, chunk_idx = idx, "chunk decompress failed: {e:?}"),
        }
    }

    if events.is_empty() {
        tracing::warn!(%session_id, "no events parsed for session — marking as failed");
        mark_status(pool, session_id, "failed").await?;
        return Ok(());
    }

    // 4. Trace → features → classify
    let trace = extract_trace(&events, &TraceConfig::default());
    let features = extract_features(&trace);
    let understanding = classify(&features, &intent_config);

    // 5. Persist
    persist_features(pool, session_id, project_id, &features).await?;
    persist_understanding(pool, session_id, project_id, &understanding).await?;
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
