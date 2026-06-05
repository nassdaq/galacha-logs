//! Renderer-queue API.
//!
//! `services/renderer` polls `/api/v1/renderer/jobs/next` to atomically claim a
//! session, renders an HLS replay + parallel meta.json, then PATCHes
//! `/api/v1/renderer/jobs/{id}` to mark it done or failed.
//!
//! All routes require the shared `RENDERER_TOKEN` via `Authorization: Bearer …`.

use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::{get, patch},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::AppError;
use crate::models::session;
use crate::AppState;

#[derive(Serialize)]
struct RenderJobResponse {
    id: Uuid,
    project_id: Uuid,
    storage_backend: String,
    start_time: chrono::DateTime<chrono::Utc>,
    end_time: Option<chrono::DateTime<chrono::Utc>>,
    metadata: serde_json::Value,
}

#[derive(Deserialize)]
struct CompleteBody {
    status: String,
    video_path: Option<String>,
    meta_path: Option<String>,
    error: Option<String>,
}

fn check_token(state: &AppState, headers: &HeaderMap) -> Result<(), AppError> {
    let expected = &state.config.renderer_token;
    if expected.is_empty() {
        return Err(AppError::NotFound("renderer disabled".into()));
    }
    let presented = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .unwrap_or("");
    if presented != expected {
        return Err(AppError::Unauthorized("invalid renderer token".into()));
    }
    Ok(())
}

async fn next_job(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Option<RenderJobResponse>>, AppError> {
    check_token(&state, &headers)?;
    let job = session::claim_next_render_job(&state.pool).await?;
    Ok(Json(job.map(|j| RenderJobResponse {
        id: j.id,
        project_id: j.project_id,
        storage_backend: j.storage_backend,
        start_time: j.start_time,
        end_time: j.end_time,
        metadata: j.metadata,
    })))
}

async fn complete_job(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
    headers: HeaderMap,
    Json(body): Json<CompleteBody>,
) -> Result<StatusCode, AppError> {
    check_token(&state, &headers)?;
    match body.status.as_str() {
        "done" => {
            let video = body.video_path.ok_or_else(|| {
                AppError::BadRequest("video_path required for status=done".into())
            })?;
            let meta = body.meta_path.ok_or_else(|| {
                AppError::BadRequest("meta_path required for status=done".into())
            })?;
            session::complete_render_job(&state.pool, id, &video, &meta).await?;
        }
        "failed" => {
            let err = body.error.unwrap_or_else(|| "unknown".into());
            session::fail_render_job(&state.pool, id, &err).await?;
            tracing::warn!(session_id = %id, error = %err, "renderer reported failure");
        }
        other => {
            return Err(AppError::BadRequest(format!(
                "invalid status: {} (expected done|failed)",
                other
            )))
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/renderer/jobs/next", get(next_job))
        .route("/api/v1/renderer/jobs/{id}", patch(complete_job))
}
