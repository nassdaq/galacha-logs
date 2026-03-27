use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct Notification {
    pub id: Uuid,
    pub user_id: Uuid,
    #[sqlx(rename = "type")]
    #[serde(rename = "type")]
    pub ntype: String,
    pub message: String,
    pub project_id: Option<Uuid>,
    pub read: bool,
    pub created_at: DateTime<Utc>,
}

/// Create a notification for a user.
pub async fn create(
    pool: &PgPool,
    user_id: Uuid,
    ntype: &str,
    message: &str,
    project_id: Option<Uuid>,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO notifications (user_id, type, message, project_id) VALUES ($1, $2, $3, $4)"
    )
    .bind(user_id)
    .bind(ntype)
    .bind(message)
    .bind(project_id)
    .execute(pool)
    .await?;
    Ok(())
}

/// Get unread count for a user.
pub async fn unread_count(pool: &PgPool, user_id: Uuid) -> Result<i64, AppError> {
    let row: (i64,) = sqlx::query_as(
        "SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND read = FALSE"
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?;
    Ok(row.0)
}

/// List recent notifications for a user (last 20).
pub async fn list_recent(pool: &PgPool, user_id: Uuid) -> Result<Vec<Notification>, AppError> {
    let notifs = sqlx::query_as::<_, Notification>(
        "SELECT * FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20"
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?;
    Ok(notifs)
}

/// Mark all as read for a user.
pub async fn mark_all_read(pool: &PgPool, user_id: Uuid) -> Result<u64, AppError> {
    let result = sqlx::query(
        "UPDATE notifications SET read = TRUE WHERE user_id = $1 AND read = FALSE"
    )
    .bind(user_id)
    .execute(pool)
    .await?;
    Ok(result.rows_affected())
}
