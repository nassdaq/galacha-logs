use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct Project {
    pub id: Uuid, 
    pub user_id: Uuid,
    pub name: String,
    pub api_key: String,
    pub created_at: DateTime<Utc>,
    pub platform: String,
}

#[derive(Debug, Deserialize)]
pub struct CreateProjectRequest {
    pub name: String,
    #[serde(default = "default_platform")]
    pub platform: String,
}

fn default_platform() -> String {
    "web".to_string()
}

pub async fn create_project(pool: &PgPool, user_id: Uuid, name: &str, platform: &str) -> Result<Project, AppError> {
    // Validate platform
    let valid_platforms = ["web", "react-native", "flutter", "swift", "kotlin"];
    let platform = if valid_platforms.contains(&platform) {
        platform
    } else {
        "web"
    };

    let project = sqlx::query_as::<_, Project>(
        "INSERT INTO projects (user_id, name, platform) VALUES ($1, $2, $3) RETURNING *"
    )
    .bind(user_id)
    .bind(name)
    .bind(platform)
    .fetch_one(pool)
    .await?;

    Ok(project)
}

pub async fn list_for_user(pool: &PgPool, user_id: Uuid) -> Result<Vec<Project>, AppError> {
    let projects = sqlx::query_as::<_, Project>(
        "SELECT * FROM projects WHERE user_id = $1
         UNION
         SELECT p.* FROM projects p
         JOIN project_members pm ON pm.project_id = p.id
         WHERE pm.user_id = $1 AND pm.accepted_at IS NOT NULL
         ORDER BY created_at DESC"
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?;

    Ok(projects)
}

pub async fn find_by_api_key(pool: &PgPool, api_key: &str) -> Result<Project, AppError> {
    sqlx::query_as::<_, Project>("SELECT * FROM projects WHERE api_key = $1")
        .bind(api_key)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| AppError::Unauthorized("Invalid API key".to_string()))
}

pub async fn delete_project(pool: &PgPool, id: Uuid, user_id: Uuid) -> Result<(), AppError> {
    // Only the owner can delete — verify ownership (not just membership)
    let rows = sqlx::query("DELETE FROM projects WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user_id)
        .execute(pool)
        .await?;

    if rows.rows_affected() == 0 {
        return Err(AppError::NotFound("Project not found or not owned by you".to_string()));
    }

    Ok(())
}

pub async fn find_by_id(pool: &PgPool, id: Uuid, user_id: Uuid) -> Result<Project, AppError> {
    sqlx::query_as::<_, Project>(
        "SELECT * FROM projects WHERE id = $1 AND (
            user_id = $2
            OR EXISTS (
                SELECT 1 FROM project_members
                WHERE project_id = $1 AND user_id = $2 AND accepted_at IS NOT NULL
            )
        )"
    )
    .bind(id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Project not found".to_string()))
}
