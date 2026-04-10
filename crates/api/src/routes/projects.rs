use axum::{extract::{Path, Query, State}, routing::{delete, get, post}, Json, Router};
use uuid::Uuid;
use serde::{Deserialize, Serialize};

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

#[derive(Deserialize)]
struct SummaryQuery {
    #[serde(default = "default_days")]
    days: i64,
}

fn default_days() -> i64 { 7 }

#[derive(Serialize)]
struct ProjectsSummary {
    total_sessions: i64,
    total_events: i64,
    unique_visitors: i64,
    avg_duration_ms: i64,
    project_count: i64,
}

/// GET /api/v1/projects/summary?days=7
/// Aggregated stats across all projects the user has access to (owned + member).
/// Single query instead of N x analytics calls on the dashboard. Uses the
/// idx_sessions_visible partial index for fast filtering.
async fn get_projects_summary(
    State(state): State<AppState>,
    auth: AuthUser,
    Query(params): Query<SummaryQuery>,
) -> Result<Json<ProjectsSummary>, AppError> {
    let days = params.days.clamp(1, 90);

    let row: (i64, i64, i64, i64, i64) = sqlx::query_as(
        r#"
        WITH user_projects AS (
            SELECT p.id
            FROM projects p
            WHERE p.user_id = $1
            UNION
            SELECT pm.project_id
            FROM project_members pm
            WHERE pm.user_id = $1 AND pm.accepted_at IS NOT NULL
        ),
        scoped AS (
            SELECT s.*
            FROM sessions s
            WHERE s.project_id IN (SELECT id FROM user_projects)
              AND s.start_time >= NOW() - ($2 || ' days')::interval
              AND (s.metadata->>'userAgent' IS NOT NULL OR s.metadata->>'platform' IS NOT NULL)
        )
        SELECT
            COUNT(*)::bigint                                                AS total_sessions,
            COALESCE(SUM(total_events)::bigint, 0)                          AS total_events,
            COUNT(DISTINCT visitor_id)::bigint                              AS unique_visitors,
            COALESCE(AVG(EXTRACT(EPOCH FROM (end_time - start_time)) * 1000)::bigint, 0) AS avg_duration_ms,
            (SELECT COUNT(*)::bigint FROM user_projects)                    AS project_count
        FROM scoped
        "#
    )
    .bind(auth.user_id)
    .bind(days.to_string())
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(ProjectsSummary {
        total_sessions: row.0,
        total_events: row.1,
        unique_visitors: row.2,
        avg_duration_ms: row.3,
        project_count: row.4,
    }))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/projects", post(create_project).get(list_projects))
        .route("/api/v1/projects/summary", get(get_projects_summary))
        .route("/api/v1/projects/{id}", delete(delete_project_handler))
}
