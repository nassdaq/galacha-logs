use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use std::io::Read;
use uuid::Uuid;

use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::models::{project, segment, session};
use crate::storage::StorageBackend;
use crate::AppState;

#[derive(Debug, Deserialize)]
pub struct SessionListQuery {
    pub project_id: Uuid,
    pub page: Option<i64>,
    pub limit: Option<i64>,
}

#[derive(Serialize)]
struct SessionListResponse {
    sessions: Vec<session::Session>,
    total: i64,
    page: i64,
    limit: i64,
}

#[derive(Serialize)]
struct SessionDetailResponse {
    session: session::Session,
    segments: Vec<segment::SessionSegment>,
}

async fn list_sessions(
    State(state): State<AppState>,
    auth: AuthUser,
    Query(query): Query<SessionListQuery>,
) -> Result<Json<SessionListResponse>, AppError> {
    // Verify user owns the project
    project::find_by_id(&state.pool, query.project_id, auth.user_id).await?;

    let page = query.page.unwrap_or(1).max(1);
    let limit = query.limit.unwrap_or(20).min(100);

    let (sessions, total) =
        session::list_for_project(&state.pool, query.project_id, page, limit).await?;

    Ok(Json(SessionListResponse {
        sessions,
        total,
        page,
        limit,
    }))
}

async fn get_session(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(session_id): Path<Uuid>,
) -> Result<Json<SessionDetailResponse>, AppError> {
    let sess = session::get_by_id(&state.pool, session_id).await?;

    // Verify user owns the project
    project::find_by_id(&state.pool, sess.project_id, auth.user_id).await?;

    let segments = segment::list_for_session(&state.pool, session_id).await?;

    Ok(Json(SessionDetailResponse {
        session: sess,
        segments,
    }))
}

async fn get_segment_data(
    State(state): State<AppState>,
    auth: AuthUser,
    Path((session_id, seq)): Path<(Uuid, i32)>,
) -> Result<impl IntoResponse, AppError> {
    let sess = session::get_by_id(&state.pool, session_id).await?;

    // Verify user owns the project
    project::find_by_id(&state.pool, sess.project_id, auth.user_id).await?;

    let seg = segment::get_by_session_and_seq(&state.pool, session_id, seq).await?;

    let compressed = state.storage.read_segment(&seg.storage_path).await?;

    // Decompress on server side so frontend gets plain JSON
    let mut decoder = GzDecoder::new(&compressed[..]);
    let mut decompressed = Vec::new();
    decoder
        .read_to_end(&mut decompressed)
        .map_err(|e| AppError::Internal(format!("Decompression failed: {}", e)))?;

    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, "application/json")],
        decompressed,
    ))
}

/// Batch endpoint: returns ALL segment events merged into one JSON array.
/// Single auth check, parallel disk reads — much faster than N individual requests.
/// CompressionLayer handles gzip over the wire (~90% smaller transfer).
async fn get_all_segments_data(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(session_id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    let sess = session::get_by_id(&state.pool, session_id).await?;

    // One auth check for all segments
    project::find_by_id(&state.pool, sess.project_id, auth.user_id).await?;

    let segments = segment::list_for_session(&state.pool, session_id).await?;

    if segments.is_empty() {
        return Ok((
            StatusCode::OK,
            [(header::CONTENT_TYPE, "application/json")],
            b"[]".to_vec(),
        ));
    }

    // Read all segments in parallel
    let futures: Vec<_> = segments
        .iter()
        .map(|seg| {
            let storage = &state.storage;
            let path = seg.storage_path.clone();
            async move { storage.read_segment(&path).await }
        })
        .collect();

    let results = futures::future::join_all(futures).await;

    // Merge all events into a single JSON array: [events_seg0, events_seg1, ...]
    let mut output = Vec::with_capacity(64 * 1024);
    output.push(b'[');
    let mut first = true;

    for compressed in results {
        let compressed = compressed?;
        let mut decoder = GzDecoder::new(&compressed[..]);
        let mut decompressed = Vec::new();
        decoder
            .read_to_end(&mut decompressed)
            .map_err(|e| AppError::Internal(format!("Decompression failed: {}", e)))?;

        let json = std::str::from_utf8(&decompressed)
            .map_err(|e| AppError::Internal(format!("Invalid UTF-8: {}", e)))?
            .trim();

        if json.len() > 2 && json.starts_with('[') && json.ends_with(']') {
            let inner = &json[1..json.len() - 1].trim();
            if !inner.is_empty() {
                if !first {
                    output.push(b',');
                }
                output.extend_from_slice(inner.as_bytes());
                first = false;
            }
        }
    }

    output.push(b']');

    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, "application/json")],
        output,
    ))
}

/// Delete a session + its segments + storage, and refund the credit
async fn delete_session(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(session_id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, AppError> {
    let sess = session::get_by_id(&state.pool, session_id).await?;
    project::find_by_id(&state.pool, sess.project_id, auth.user_id).await?;

    // Delete segment storage files
    let segments = segment::list_for_session(&state.pool, session_id).await?;
    for seg in &segments {
        let _ = state.storage.delete_segment(&seg.storage_path).await;
    }

    // Delete segments from DB
    sqlx::query("DELETE FROM segments WHERE session_id = $1")
        .bind(session_id)
        .execute(&state.pool)
        .await?;

    // Delete session
    sqlx::query("DELETE FROM sessions WHERE id = $1")
        .bind(session_id)
        .execute(&state.pool)
        .await?;

    // Refund 1 credit
    sqlx::query(
        "UPDATE session_credits SET used_this_month = GREATEST(used_this_month - 1, 0) WHERE user_id = $1"
    )
    .bind(auth.user_id)
    .execute(&state.pool)
    .await?;

    Ok(Json(serde_json::json!({ "deleted": true })))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/sessions", get(list_sessions))
        .route("/api/v1/sessions/{session_id}", get(get_session).delete(delete_session))
        .route(
            "/api/v1/sessions/{session_id}/segments/{seq}",
            get(get_segment_data),
        )
        .route(
            "/api/v1/sessions/{session_id}/segments",
            get(get_all_segments_data),
        )
}
