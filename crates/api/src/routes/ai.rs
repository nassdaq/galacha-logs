//! Super Galacha chat route.
//!
//! POST /api/v1/projects/:project_id/ai/chat
//!   body: { messages: [...], context?: { page, session_id?, bucket_fingerprint? } }
//!   returns: { reply, model, tokens_in, tokens_out, context_summary }

use axum::{
    extract::{Path, State},
    routing::post,
    Json, Router,
};
use uuid::Uuid;

use crate::error::AppError;
use crate::intelligence::{handle_chat, ChatRequest, ChatResponseBody};
use crate::middleware::auth::AuthUser;
use crate::models::project;
use crate::AppState;

async fn chat(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Json(body): Json<ChatRequest>,
) -> Result<Json<ChatResponseBody>, AppError> {
    let proj = project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let resp = handle_chat(
        &state.pool,
        &state.llm,
        project_id,
        Some(&proj.name),
        body,
    )
    .await?;

    Ok(Json(resp))
}

pub fn router() -> Router<AppState> {
    Router::new().route("/api/v1/projects/{project_id}/ai/chat", post(chat))
}
