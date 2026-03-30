use axum::{
    extract::{Path, Query, State},
    http::{header, StatusCode},
    response::IntoResponse,
    routing::{delete, get},
    Json, Router,
};
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use std::io::Read;
use uuid::Uuid;

use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::models::{project, session};
use crate::storage::StorageBackend;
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

    // Try new single-file path first, fall back to legacy segment 0
    let storage_path = format!("{}/{}/events.json.gz", sess.project_id, sess.id);
    let compressed = match state.storage.read_segment(&storage_path).await {
        Ok(data) => data,
        Err(_) => {
            // Legacy fallback: try segment 0
            let legacy_path = format!("{}/{}/0.json.gz", sess.project_id, sess.id);
            state.storage.read_segment(&legacy_path).await?
        }
    };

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

/// DELETE /api/v1/sessions/:id — delete a session and its storage
async fn delete_session(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(session_id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, AppError> {
    let sess = session::get_by_id(&state.pool, session_id).await?;
    project::find_by_id(&state.pool, sess.project_id, auth.user_id).await?;

    // Delete storage files
    use crate::storage::StorageBackend;
    let path = format!("{}/{}/events.json.gz", sess.project_id, sess.id);
    let _ = state.storage.delete_segment(&path).await;
    // Legacy segments
    for i in 0..20 {
        let legacy = format!("{}/{}/{}.json.gz", sess.project_id, sess.id, i);
        let _ = state.storage.delete_segment(&legacy).await;
    }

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

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/sessions", get(list_sessions))
        .route("/api/v1/sessions/{session_id}", get(get_session).delete(delete_session))
        // Both old and new paths point to same handler for backward compat
        .route("/api/v1/sessions/{session_id}/segments", get(get_session_events))
        .route("/api/v1/sessions/{session_id}/events", get(get_session_events))
}
