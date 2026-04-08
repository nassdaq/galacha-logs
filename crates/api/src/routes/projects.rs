use axum::{extract::{Path, State}, routing::{delete, post}, Json, Router};
use uuid::Uuid;
use serde::Serialize;

use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::models::project::{self, CreateProjectRequest, Project};
use crate::AppState;

#[derive(Serialize)]
struct ProjectResponse {
    project: Project,
}

#[derive(Serialize)]
struct ProjectsListResponse {
    projects: Vec<Project>,
}

async fn create_project(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(body): Json<CreateProjectRequest>,
) -> Result<Json<ProjectResponse>, AppError> {
    if body.name.is_empty() {
        return Err(AppError::BadRequest("Project name is required".to_string()));
    }

    let new_project = project::create_project(&state.pool, auth.user_id, &body.name, &body.platform).await?;

    Ok(Json(ProjectResponse {
        project: new_project,
    }))
}

async fn list_projects(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<ProjectsListResponse>, AppError> {
    let projects = project::list_for_user(&state.pool, auth.user_id).await?;

    Ok(Json(ProjectsListResponse { projects }))
}

async fn delete_project_handler(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, AppError> {
    project::delete_project(&state.pool, id, auth.user_id).await?;
    Ok(Json(serde_json::json!({ "deleted": true })))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/projects", post(create_project).get(list_projects))
        .route("/api/v1/projects/{id}", delete(delete_project_handler))
}
