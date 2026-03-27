use axum::{
    extract::{Path, Query, State},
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
    github_login: Option<String>,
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

    let m = member::invite(&state.pool, project_id, &body.email, &role, body.github_login.as_deref()).await?;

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

/// GET /api/v1/github/search?q=username — search GitHub users
async fn search_github_users(
    _auth: AuthUser,
    Query(query): Query<GithubSearchQuery>,
) -> Result<Json<Vec<GithubUserResult>>, AppError> {
    let q = query.q.trim();
    if q.len() < 2 {
        return Ok(Json(vec![]));
    }

    let http = reqwest::Client::new();
    let res = http
        .get(format!("https://api.github.com/search/users?q={}&per_page=5", urlencoding::encode(q)))
        .header("User-Agent", "Galacha-Logs")
        .header("Accept", "application/vnd.github.v3+json")
        .send()
        .await
        .map_err(|e| AppError::Internal(format!("GitHub search failed: {}", e)))?;

    if !res.status().is_success() {
        return Ok(Json(vec![]));
    }

    let body: serde_json::Value = res.json().await.unwrap_or_default();
    let items = body["items"].as_array().cloned().unwrap_or_default();

    let results: Vec<GithubUserResult> = items.iter().filter_map(|u| {
        Some(GithubUserResult {
            login: u["login"].as_str()?.to_string(),
            avatar_url: u["avatar_url"].as_str().unwrap_or_default().to_string(),
            html_url: u["html_url"].as_str().unwrap_or_default().to_string(),
        })
    }).collect();

    Ok(Json(results))
}

#[derive(Deserialize)]
struct GithubSearchQuery {
    q: String,
}

#[derive(Serialize)]
struct GithubUserResult {
    login: String,
    avatar_url: String,
    html_url: String,
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/projects/{project_id}/members", post(invite_member).get(list_members))
        .route("/api/v1/projects/{project_id}/members/{email}", delete(remove_member))
        .route("/api/v1/github/search", get(search_github_users))
}
