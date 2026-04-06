use axum::{extract::State, routing::post, Json, Router};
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

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/projects", post(create_project).get(list_projects))
}
