use axum::{
    extract::{Query, State},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::AppState;

#[derive(Debug, Deserialize)]
pub struct ErrorsQuery {
    pub project_id: Option<Uuid>,
    #[serde(default = "default_days")]
    pub days: i32,
    #[serde(default = "default_limit")]
    pub limit: i32,
}

fn default_days() -> i32 { 7 }
fn default_limit() -> i32 { 10 }

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct TopError {
    pub message: String,
    pub count: i64,
    pub last_seen: chrono::DateTime<chrono::Utc>,
    pub source: Option<String>,
    pub project_name: Option<String>,
    pub project_id: Option<uuid::Uuid>,
}

#[derive(Debug, Serialize)]
pub struct ErrorsResponse {
    pub errors: Vec<TopError>,
    pub total_errors: i64,
}

async fn get_top_errors(
    State(state): State<AppState>,
    auth: AuthUser,
    Query(params): Query<ErrorsQuery>,
) -> Result<Json<ErrorsResponse>, AppError> {
    let days = params.days.min(90).max(1);
    let limit = params.limit.min(50).max(1);

    // If project_id is specified, verify access
    let errors = if let Some(project_id) = params.project_id {
        // Verify user has access to this project
        let _project = sqlx::query_scalar::<_, Uuid>(
            "SELECT id FROM projects WHERE id = $1 AND (
                user_id = $2
                OR EXISTS (
                    SELECT 1 FROM project_members
                    WHERE project_id = $1 AND user_id = $2 AND accepted_at IS NOT NULL
                )
            )"
        )
        .bind(project_id)
        .bind(auth.user_id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound("Project not found".to_string()))?;

        sqlx::query_as::<_, TopError>(
            "SELECT
                e.message,
                COUNT(*) as count,
                MAX(e.timestamp) as last_seen,
                MAX(e.source) as source,
                MAX(p.name) as project_name,
                e.project_id as project_id
             FROM errors e
             JOIN projects p ON e.project_id = p.id
             WHERE e.project_id = $1 AND e.timestamp > NOW() - INTERVAL '1 day' * $2
             GROUP BY e.message, e.project_id
             ORDER BY count DESC
             LIMIT $3"
        )
        .bind(project_id)
        .bind(days)
        .bind(limit)
        .fetch_all(&state.pool)
        .await?
    } else {
        // Get errors across all user's projects
        sqlx::query_as::<_, TopError>(
            "SELECT
                e.message,
                COUNT(*) as count,
                MAX(e.timestamp) as last_seen,
                MAX(e.source) as source,
                MAX(p.name) as project_name,
                e.project_id as project_id
             FROM errors e
             JOIN projects p ON e.project_id = p.id
             WHERE p.user_id = $1 AND e.timestamp > NOW() - INTERVAL '1 day' * $2
             GROUP BY e.message, e.project_id
             ORDER BY count DESC
             LIMIT $3"
        )
        .bind(auth.user_id)
        .bind(days)
        .bind(limit)
        .fetch_all(&state.pool)
        .await?
    };

    // Get total error count
    let total_errors = if let Some(project_id) = params.project_id {
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM errors WHERE project_id = $1 AND timestamp > NOW() - INTERVAL '1 day' * $2"
        )
        .bind(project_id)
        .bind(days)
        .fetch_one(&state.pool)
        .await?
    } else {
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM errors e
             JOIN projects p ON e.project_id = p.id
             WHERE p.user_id = $1 AND e.timestamp > NOW() - INTERVAL '1 day' * $2"
        )
        .bind(auth.user_id)
        .bind(days)
        .fetch_one(&state.pool)
        .await?
    };

    Ok(Json(ErrorsResponse { errors, total_errors }))
}

pub fn router() -> Router<AppState> {
    Router::new().route("/api/v1/errors", get(get_top_errors))
}
