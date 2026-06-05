use axum::{
    body::Bytes,
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use std::io::Read;
use uuid::Uuid;

use crate::error::AppError;
use crate::middleware::api_key::ApiKeyProject;
use crate::middleware::auth::AuthUser;
use crate::models::{project, session};
use crate::storage::StorageBackend;
use crate::video::generate_session_video;
use crate::AppState;

#[derive(Debug, Deserialize)]
pub struct SessionListQuery {
    pub project_id: Uuid,
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub search: Option<String>,
}

#[derive(Serialize)]
struct SessionListResponse {
    sessions: Vec<session::Session>,
    total: i64,
    total_events: i64,
    page: i64,
    limit: i64,
}

#[derive(Serialize)]
struct SessionDetailResponse {
    session: session::Session,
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

    let (sessions, total) = if let Some(ref search) = query.search {
        if !search.is_empty() {
            session::list_for_project_search(&state.pool, query.project_id, page, limit, search).await?
        } else {
            session::list_for_project(&state.pool, query.project_id, page, limit).await?
        }
    } else {
        session::list_for_project(&state.pool, query.project_id, page, limit).await?
    };

    // Get total events for this project
    let total_events: (i64,) = sqlx::query_as(
        "SELECT COALESCE(SUM(total_events)::bigint, 0) FROM sessions WHERE project_id = $1"
    )
    .bind(query.project_id)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(SessionListResponse {
        sessions,
        total,
        total_events: total_events.0,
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

    // Lazy render trigger — first time anyone opens a session in the dashboard,
    // enqueue it for HLS rendering. Idempotent; only flips NULL/'failed' → 'pending'.
    if sess.render_state.is_none() || sess.render_state.as_deref() == Some("failed") {
        let _ = session::enqueue_render(&state.pool, sess.id).await;
    }

    Ok(Json(SessionDetailResponse {
        session: sess,
    }))
}

/// Returns all events for a session as a single JSON array.
async fn get_session_events(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(session_id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    let sess = session::get_by_id(&state.pool, session_id).await?;
    project::find_by_id(&state.pool, sess.project_id, auth.user_id).await?;

    let session_dir = format!("{}/{}", sess.project_id, sess.id);

    // Route directly to the backend this session was written to — switching
    // the active backend must not affect replay of historical sessions.
    let stamped = state.storage.for_backend(&sess.storage_backend).await;

    // Try chunked storage first (new format)
    let chunks = match stamped.read_all_chunks(&session_dir).await {
        Ok(c) if !c.is_empty() => c,
        _ => {
            // Fall through to router-level fallback if the stamped backend is
            // empty/down — this catches sessions whose chunks landed on a
            // different backend (e.g. split across a switch).
            match state.storage.read_all_chunks(&session_dir).await {
                Ok(c) if !c.is_empty() => c,
                _ => {
                    // Legacy single-file format.
                    let storage_path = format!("{}/{}/events.json.gz", sess.project_id, sess.id);
                    match state.storage.read_segment(&storage_path).await {
                        Ok(data) => vec![data],
                        Err(_) => {
                            let legacy_path = format!("{}/{}/0.json.gz", sess.project_id, sess.id);
                            vec![state.storage.read_segment(&legacy_path).await?]
                        }
                    }
                }
            }
        }
    };

    // Merge all chunks into a single JSON array
    let mut all_events: Vec<serde_json::Value> = Vec::new();
    for (idx, chunk) in chunks.iter().enumerate() {
        // Skip empty chunks
        if chunk.is_empty() {
            tracing::warn!(session_id = %session_id, chunk_idx = idx, "Skipping empty chunk");
            continue;
        }

        // Try gzip decompression
        let decompressed = {
            let mut decoder = GzDecoder::new(&chunk[..]);
            let mut buf = Vec::new();
            match decoder.read_to_end(&mut buf) {
                Ok(_) => buf,
                Err(e) => {
                    tracing::warn!(
                        session_id = %session_id,
                        chunk_idx = idx,
                        chunk_len = chunk.len(),
                        error = %e,
                        "Failed to decompress chunk, trying as raw JSON"
                    );
                    // Maybe it's not gzipped - try raw
                    chunk.clone()
                }
            }
        };

        match serde_json::from_slice::<Vec<serde_json::Value>>(&decompressed) {
            Ok(events) => all_events.extend(events),
            Err(_) => {
                // Try as single event (legacy)
                if let Ok(event) = serde_json::from_slice::<serde_json::Value>(&decompressed) {
                    all_events.push(event);
                } else {
                    tracing::warn!(
                        session_id = %session_id,
                        chunk_idx = idx,
                        "Chunk is not valid JSON, skipping"
                    );
                }
            }
        }
    }

    let output = serde_json::to_vec(&all_events)
        .map_err(|e| AppError::Internal(format!("Serialization failed: {}", e)))?;

    Ok((
        StatusCode::OK,
        [(header::CONTENT_TYPE, "application/json")],
        output,
    ))
}

/// DELETE /api/v1/sessions/:id — delete a session and its storage
async fn delete_session(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(session_id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, AppError> {
    let sess = session::get_by_id(&state.pool, session_id).await?;
    project::find_by_id(&state.pool, sess.project_id, auth.user_id).await?;

    // Delete session storage directory (chunks + legacy files)
    use crate::storage::StorageBackend;
    let session_dir = format!("{}/{}", sess.project_id, sess.id);
    let _ = state.storage.delete_dir(&session_dir).await;

    // Delete from DB
    sqlx::query("DELETE FROM session_segments WHERE session_id = $1")
        .bind(session_id)
        .execute(&state.pool)
        .await?;
    sqlx::query("DELETE FROM sessions WHERE id = $1")
        .bind(session_id)
        .execute(&state.pool)
        .await?;

    Ok(Json(serde_json::json!({ "deleted": true })))
}

/// GET /api/v1/sessions/:session_id/frames/:filename — retrieve a screen capture frame
async fn get_frame(
    State(state): State<AppState>,
    auth: AuthUser,
    Path((session_id, filename)): Path<(Uuid, String)>,
) -> Result<impl IntoResponse, AppError> {
    // Verify session access
    let sess = sqlx::query_as::<_, session::Session>(
        "SELECT s.* FROM sessions s
         JOIN projects p ON s.project_id = p.id
         WHERE s.id = $1 AND (
           p.user_id = $2
           OR EXISTS (SELECT 1 FROM project_members WHERE project_id = p.id AND user_id = $2 AND accepted_at IS NOT NULL)
         )"
    )
    .bind(session_id)
    .bind(auth.user_id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Session not found".to_string()))?;

    let safe_filename = filename.replace("..", "").replace('/', "");
    let frame_path = format!("{}/{}/frames/{}", sess.project_id, session_id, safe_filename);

    let data = state.storage.read_segment(&frame_path).await
        .map_err(|_| AppError::NotFound("Frame not found".to_string()))?;

    let content_type = if safe_filename.ends_with(".png") { "image/png" } else { "image/jpeg" };

    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, content_type.to_string()),
            (header::CACHE_CONTROL, "public, max-age=31536000, immutable".to_string()),
        ],
        data,
    ))
}

/// POST /api/v1/sessions/:session_id/frames — upload a screen frame, returns frame_ref
/// SDK sends raw JPEG/PNG bytes with Content-Type header.
/// Returns { "frame_ref": "abc123.jpeg" } — the SDK replaces inline base64 data with this ref.
async fn upload_frame(
    State(state): State<AppState>,
    api_key_project: ApiKeyProject,
    Path(session_id): Path<Uuid>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<serde_json::Value>, AppError> {
    let project = api_key_project.project;

    // Verify session belongs to project
    let _sess = sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM sessions WHERE id = $1 AND project_id = $2"
    )
    .bind(session_id)
    .bind(project.id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Session not found".to_string()))?;

    // Determine format from Content-Type
    let content_type = headers.get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("image/jpeg");
    let ext = if content_type.contains("png") { "png" } else { "jpeg" };

    // Generate unique filename
    let frame_id = uuid::Uuid::new_v4();
    let filename = format!("{}.{}", frame_id, ext);
    let frame_path = format!("{}/{}/frames/{}", project.id, session_id, filename);

    // Store the raw frame bytes
    state.storage.store_segment(&frame_path, &body).await?;

    Ok(Json(serde_json::json!({ "frame_ref": filename })))
}

/// GET /api/v1/sessions/:session_id/replay.mp4 — generate/serve video replay
/// Loads all frame events, composites diffs onto base frames, runs ffmpeg to create mp4.
/// Result is cached in storage so subsequent requests are instant.
async fn get_replay_video(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(session_id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    let sess = session::get_by_id(&state.pool, session_id).await?;
    project::find_by_id(&state.pool, sess.project_id, auth.user_id).await?;

    // Load all events from storage (same logic as get_session_events).
    // Route to the backend this session was stamped on; fall back to router.
    let session_dir = format!("{}/{}", sess.project_id, sess.id);
    let stamped = state.storage.for_backend(&sess.storage_backend).await;
    let chunks = match stamped.read_all_chunks(&session_dir).await {
        Ok(c) if !c.is_empty() => c,
        _ => match state.storage.read_all_chunks(&session_dir).await {
            Ok(c) if !c.is_empty() => c,
            _ => {
                let legacy_path = format!("{}/{}/0.json.gz", sess.project_id, sess.id);
                match state.storage.read_segment(&legacy_path).await {
                    Ok(data) => vec![data],
                    Err(_) => return Err(AppError::NotFound("No session data".to_string())),
                }
            }
        },
    };

    let mut all_events: Vec<serde_json::Value> = Vec::new();
    for chunk in chunks.iter() {
        if chunk.is_empty() {
            continue;
        }
        let decompressed = {
            let mut decoder = GzDecoder::new(&chunk[..]);
            let mut buf = Vec::new();
            match decoder.read_to_end(&mut buf) {
                Ok(_) => buf,
                Err(_) => chunk.clone(),
            }
        };
        if let Ok(events) = serde_json::from_slice::<Vec<serde_json::Value>>(&decompressed) {
            all_events.extend(events);
        }
    }

    let mp4 = generate_session_video(&state, sess.project_id, sess.id, &all_events).await?;

    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "video/mp4".to_string()),
            (header::CACHE_CONTROL, "public, max-age=3600".to_string()),
        ],
        mp4,
    ))
}

/// Proxy any file inside `<project>/<session>/replay/...` (HLS manifest, .ts
/// segments, meta.json) so the dashboard can fetch them without exposing the
/// MinIO bucket publicly. Reads come from the backend the session was stamped
/// on so a backend flip mid-life doesn't break playback.
async fn get_replay_asset(
    State(state): State<AppState>,
    auth: AuthUser,
    Path((session_id, filename)): Path<(Uuid, String)>,
) -> Result<impl IntoResponse, AppError> {
    // Path-traversal guard — only basenames allowed.
    if filename.contains('/') || filename.contains("..") || filename.is_empty() {
        return Err(AppError::BadRequest("invalid filename".into()));
    }

    let sess = session::get_by_id(&state.pool, session_id).await?;
    project::find_by_id(&state.pool, sess.project_id, auth.user_id).await?;

    // Rendered HLS bundles live on whichever backend `REPLAY_OUTPUT_BACKEND`
    // points at (must match the renderer's OUTPUT_BACKEND).
    let key = format!("{}/{}/replay/{}", sess.project_id, sess.id, filename);
    let target = state.storage.for_backend(&state.config.replay_output_backend).await;
    let bytes = target.read_segment(&key).await?;

    let content_type = if filename.ends_with(".m3u8") {
        "application/vnd.apple.mpegurl"
    } else if filename.ends_with(".ts") {
        "video/mp2t"
    } else if filename.ends_with(".json") {
        "application/json"
    } else {
        "application/octet-stream"
    };

    Ok((
        [
            (header::CONTENT_TYPE, content_type.to_string()),
            (header::CACHE_CONTROL, "public, max-age=86400, immutable".to_string()),
        ],
        bytes,
    ))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/sessions", get(list_sessions))
        .route("/api/v1/sessions/{session_id}", get(get_session).delete(delete_session))
        .route("/api/v1/sessions/{session_id}/segments", get(get_session_events))
        .route("/api/v1/sessions/{session_id}/events", get(get_session_events))
        .route("/api/v1/sessions/{session_id}/frames", post(upload_frame))
        .route("/api/v1/sessions/{session_id}/frames/{filename}", get(get_frame))
        .route("/api/v1/sessions/{session_id}/replay.mp4", get(get_replay_video))
        .route("/api/v1/sessions/{session_id}/replay/{filename}", get(get_replay_asset))
}
