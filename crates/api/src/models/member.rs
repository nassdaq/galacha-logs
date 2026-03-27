use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct ProjectMember {
    pub id: Uuid,
    pub project_id: Uuid,
    pub user_id: Option<Uuid>,
    pub email: String,
    pub role: String,
    pub invited_at: DateTime<Utc>,
    pub accepted_at: Option<DateTime<Utc>>,
}

/// Invite a user by email. If they already have an account, auto-accept.
pub async fn invite(
    pool: &PgPool,
    project_id: Uuid,
    email: &str,
    role: &str,
) -> Result<ProjectMember, AppError> {
    // Check if user already exists with this email
    let existing_user: Option<(Uuid,)> = sqlx::query_as(
        "SELECT id FROM users WHERE email = $1"
    )
    .bind(email)
    .fetch_optional(pool)
    .await?;

    let (user_id, accepted_at) = match existing_user {
        Some((uid,)) => (Some(uid), Some(Utc::now())),
        None => (None, None),
    };

    let member = sqlx::query_as::<_, ProjectMember>(
        "INSERT INTO project_members (project_id, user_id, email, role, accepted_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (project_id, email) DO UPDATE SET role = $4
         RETURNING *"
    )
    .bind(project_id)
    .bind(user_id)
    .bind(email)
    .bind(role)
    .bind(accepted_at)
    .fetch_one(pool)
    .await?;

    Ok(member)
}

/// List all members for a project.
pub async fn list_for_project(pool: &PgPool, project_id: Uuid) -> Result<Vec<ProjectMember>, AppError> {
    let members = sqlx::query_as::<_, ProjectMember>(
        "SELECT * FROM project_members WHERE project_id = $1 ORDER BY invited_at"
    )
    .bind(project_id)
    .fetch_all(pool)
    .await?;

    Ok(members)
}

/// Remove a member by email.
pub async fn remove(pool: &PgPool, project_id: Uuid, email: &str) -> Result<(), AppError> {
    sqlx::query("DELETE FROM project_members WHERE project_id = $1 AND email = $2")
        .bind(project_id)
        .bind(email)
        .execute(pool)
        .await?;

    Ok(())
}

/// Auto-accept all pending invites for a user when they sign up/login.
pub async fn auto_accept_pending(pool: &PgPool, user_id: Uuid, email: &str) -> Result<u64, AppError> {
    let result = sqlx::query(
        "UPDATE project_members SET user_id = $1, accepted_at = NOW()
         WHERE email = $2 AND accepted_at IS NULL"
    )
    .bind(user_id)
    .bind(email)
    .execute(pool)
    .await?;

    Ok(result.rows_affected())
}
