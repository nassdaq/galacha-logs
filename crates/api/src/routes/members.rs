use axum::{
    extract::{Path, State},
    routing::{delete, get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::models::{member, project};
use crate::AppState;

#[derive(Deserialize)]
struct InviteRequest {
    email: String,
    role: Option<String>,
}

#[derive(Serialize)]
struct MembersResponse {
    members: Vec<member::ProjectMember>,
}

#[derive(Serialize)]
struct InviteResponse {
    member: member::ProjectMember,
}

/// POST /api/v1/projects/:id/members — invite (owner only)
async fn invite_member(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Json(body): Json<InviteRequest>,
) -> Result<Json<InviteResponse>, AppError> {
    // Only project owner can invite
    let proj = project::find_by_id(&state.pool, project_id, auth.user_id).await?;
    if proj.user_id != auth.user_id {
        return Err(AppError::Forbidden("Only the project owner can invite members".to_string()));
    }

    if body.email.is_empty() || !body.email.contains('@') {
        return Err(AppError::BadRequest("Valid email is required".to_string()));
    }

    let role = body.role.unwrap_or_else(|| "viewer".to_string());
    if !["viewer", "editor"].contains(&role.as_str()) {
        return Err(AppError::BadRequest("Role must be 'viewer' or 'editor'".to_string()));
    }

    let m = member::invite(&state.pool, project_id, &body.email, &role).await?;

    Ok(Json(InviteResponse { member: m }))
}

/// GET /api/v1/projects/:id/members — list members
async fn list_members(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
) -> Result<Json<MembersResponse>, AppError> {
    // Must have access to project (owner or member)
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let members = member::list_for_project(&state.pool, project_id).await?;

    Ok(Json(MembersResponse { members }))
}

/// DELETE /api/v1/projects/:id/members/:email — remove (owner only)
async fn remove_member(
    State(state): State<AppState>,
    auth: AuthUser,
    Path((project_id, email)): Path<(Uuid, String)>,
) -> Result<Json<serde_json::Value>, AppError> {
    let proj = project::find_by_id(&state.pool, project_id, auth.user_id).await?;
    if proj.user_id != auth.user_id {
        return Err(AppError::Forbidden("Only the project owner can remove members".to_string()));
    }

    member::remove(&state.pool, project_id, &email).await?;

    Ok(Json(serde_json::json!({ "removed": true })))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/projects/{project_id}/members", post(invite_member).get(list_members))
        .route("/api/v1/projects/{project_id}/members/{email}", delete(remove_member))
}
