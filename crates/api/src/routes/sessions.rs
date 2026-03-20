use axum::{
    body::Body,
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use flate2::read::GzDecoder;
use futures::{stream, StreamExt};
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

/// Batch endpoint: streams ALL segment events as a single JSON array.
/// Single auth check, then streams each segment as it's decompressed —
/// the client starts receiving data immediately instead of waiting for all segments.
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
            Body::from("[]"),
        ));
    }

    // Collect storage paths to stream
    let paths: Vec<String> = segments.iter().map(|s| s.storage_path.clone()).collect();
    let storage = state.storage.clone();

    // Stream: emit "[", then each segment's inner events with commas, then "]"
    let body_stream = stream::once(async { Ok::<_, std::io::Error>(bytes::Bytes::from_static(b"[")) })
        .chain(stream::iter(paths.into_iter().enumerate()).then(
            move |(i, path)| {
                let storage = storage.clone();
                async move {
                    let compressed = storage.read_segment(&path).await.map_err(|e| {
                        std::io::Error::new(std::io::ErrorKind::Other, format!("{:?}", e))
                    })?;

                    let mut decoder = GzDecoder::new(&compressed[..]);
                    let mut decompressed = Vec::new();
                    decoder.read_to_end(&mut decompressed)?;

                    let json = std::str::from_utf8(&decompressed)
                        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?
                        .trim();

                    if json.len() > 2 && json.starts_with('[') && json.ends_with(']') {
                        let inner = json[1..json.len() - 1].trim();
                        if !inner.is_empty() {
                            let mut chunk = Vec::with_capacity(inner.len() + 1);
                            if i > 0 {
                                chunk.push(b',');
                            }
                            chunk.extend_from_slice(inner.as_bytes());
                            return Ok(bytes::Bytes::from(chunk));
                        }
                    }
                    Ok(bytes::Bytes::new())
                }
            },
        ))
        .chain(stream::once(async {
            Ok::<_, std::io::Error>(bytes::Bytes::from_static(b"]"))
        }));

    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, "application/json")],
        Body::from_stream(body_stream),
    ))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/sessions", get(list_sessions))
        .route("/api/v1/sessions/{session_id}", get(get_session))
        .route(
            "/api/v1/sessions/{session_id}/segments/{seq}",
            get(get_segment_data),
        )
        .route(
            "/api/v1/sessions/{session_id}/segments",
            get(get_all_segments_data),
        )
}
