use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct Session {
    pub id: Uuid,
    pub project_id: Uuid,
    pub visitor_id: String,
    pub user_identifier: Option<String>,
    pub start_time: DateTime<Utc>,
    pub end_time: Option<DateTime<Utc>>,
    pub segment_count: i32,
    pub total_events: i32,
    pub metadata: serde_json::Value,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct SessionListParams {
    pub project_id: Uuid,
    pub page: Option<i64>,
    pub limit: Option<i64>,
}

/// Returns (session, is_new) — uses the SDK-provided session_id directly.
/// The SDK generates a unique session_id per tab (via sessionStorage) so
/// closing the window = session over. No more 30-minute time-window matching.
/// Falls back to visitor_id + time window if no session_id is provided (legacy SDKs).
pub async fn find_or_create(
    pool: &PgPool,
    project_id: Uuid,
    visitor_id: &str,
    sdk_session_id: Option<&str>,
    now: DateTime<Utc>,
) -> Result<(Session, bool), AppError> {
    // If SDK sent a session_id, use it as a deterministic lookup key.
    // Same session_id = same session. Different session_id = different session.
    if let Some(sid) = sdk_session_id {
        // Try to parse as UUID — the SDK uses crypto.randomUUID()
        if let Ok(session_uuid) = Uuid::parse_str(sid) {
            let row = sqlx::query_as::<_, SessionWithFlag>(
                r#"
                WITH existing AS (
                    SELECT *, false AS is_new FROM sessions
                    WHERE id = $1
                    LIMIT 1
                ),
                inserted AS (
                    INSERT INTO sessions (id, project_id, visitor_id, start_time)
                    SELECT $1, $2, $3, $4
                    WHERE NOT EXISTS (SELECT 1 FROM existing)
                    RETURNING *, true AS is_new
                )
                SELECT * FROM existing UNION ALL SELECT * FROM inserted LIMIT 1
                "#
            )
            .bind(session_uuid)
            .bind(project_id)
            .bind(visitor_id)
            .bind(now)
            .fetch_one(pool)
            .await?;

            let is_new = row.is_new;
            return Ok((row.into_session(), is_new));
        }
    }

    // Legacy fallback: visitor_id + 30-minute window
    let cutoff = now - Duration::minutes(30);

    let row = sqlx::query_as::<_, SessionWithFlag>(
        r#"
        WITH existing AS (
            SELECT *, false AS is_new FROM sessions
            WHERE project_id = $1 AND visitor_id = $2 AND start_time > $3
              AND (end_time IS NULL OR end_time > $3)
            ORDER BY start_time DESC LIMIT 1
        ),
        inserted AS (
            INSERT INTO sessions (project_id, visitor_id, start_time)
            SELECT $1, $2, $4
            WHERE NOT EXISTS (SELECT 1 FROM existing)
            RETURNING *, true AS is_new
        )
        SELECT * FROM existing UNION ALL SELECT * FROM inserted LIMIT 1
        "#
    )
    .bind(project_id)
    .bind(visitor_id)
    .bind(cutoff)
    .bind(now)
    .fetch_one(pool)
    .await?;

    let is_new = row.is_new;
    Ok((row.into_session(), is_new))
}

#[derive(sqlx::FromRow)]
struct SessionWithFlag {
    id: Uuid,
    project_id: Uuid,
    visitor_id: String,
    user_identifier: Option<String>,
    start_time: DateTime<Utc>,
    end_time: Option<DateTime<Utc>>,
    segment_count: i32,
    total_events: i32,
    metadata: serde_json::Value,
    created_at: DateTime<Utc>,
    is_new: bool,
}

impl SessionWithFlag {
    fn into_session(self) -> Session {
        Session {
            id: self.id,
            project_id: self.project_id,
            visitor_id: self.visitor_id,
            user_identifier: self.user_identifier,
            start_time: self.start_time,
            end_time: self.end_time,
            segment_count: self.segment_count,
            total_events: self.total_events,
            metadata: self.metadata,
            created_at: self.created_at,
        }
    }
}

pub async fn list_for_project(
    pool: &PgPool,
    project_id: Uuid,
    page: i64,
    limit: i64,
) -> Result<(Vec<Session>, i64)> {
    let offset = (page - 1) * limit;

    // Both queries use the partial index `idx_sessions_visible` from migration 015,
    // which indexes (project_id, start_time DESC) WHERE metadata has userAgent OR platform.
    // Count + list run in parallel on the same connection pool.
    let count_fut = sqlx::query_as::<_, (i64,)>(
        "SELECT COUNT(*) FROM sessions
         WHERE project_id = $1
           AND (metadata->>'userAgent' IS NOT NULL OR metadata->>'platform' IS NOT NULL)"
    )
    .bind(project_id)
    .fetch_one(pool);

    let list_fut = sqlx::query_as::<_, Session>(
        "SELECT * FROM sessions
         WHERE project_id = $1
           AND (metadata->>'userAgent' IS NOT NULL OR metadata->>'platform' IS NOT NULL)
         ORDER BY start_time DESC
         LIMIT $2 OFFSET $3"
    )
    .bind(project_id)
    .bind(limit)
    .bind(offset)
    .fetch_all(pool);

    let (total, sessions) = tokio::try_join!(count_fut, list_fut)?;
    Ok((sessions, total.0))
}

pub async fn list_for_project_search(
    pool: &PgPool,
    project_id: Uuid,
    page: i64,
    limit: i64,
    search: &str,
) -> Result<(Vec<Session>, i64)> {
    let offset = (page - 1) * limit;
    let pattern = format!("%{}%", search);

    // Parallelized count + list. Uses idx_sessions_visible partial index
    // for the userAgent/platform filter. `metadata::text ILIKE` is still
    // unindexed — consider a dedicated search column if this gets slow.
    let count_fut = sqlx::query_as::<_, (i64,)>(
        "SELECT COUNT(*) FROM sessions
         WHERE project_id = $1
           AND (metadata->>'userAgent' IS NOT NULL OR metadata->>'platform' IS NOT NULL)
           AND (user_identifier ILIKE $2 OR metadata::text ILIKE $2)"
    )
    .bind(project_id)
    .bind(&pattern)
    .fetch_one(pool);

    let list_fut = sqlx::query_as::<_, Session>(
        "SELECT * FROM sessions
         WHERE project_id = $1
           AND (metadata->>'userAgent' IS NOT NULL OR metadata->>'platform' IS NOT NULL)
           AND (user_identifier ILIKE $2 OR metadata::text ILIKE $2)
         ORDER BY start_time DESC
         LIMIT $3 OFFSET $4"
    )
    .bind(project_id)
    .bind(&pattern)
    .bind(limit)
    .bind(offset)
    .fetch_all(pool);

    let (total, sessions) = tokio::try_join!(count_fut, list_fut)?;
    Ok((sessions, total.0))
}

pub async fn get_by_id(pool: &PgPool, id: Uuid) -> Result<Session, AppError> {
    sqlx::query_as::<_, Session>("SELECT * FROM sessions WHERE id = $1")
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| AppError::NotFound("Session not found".to_string()))
}

pub async fn update_events(
    pool: &PgPool,
    id: Uuid,
    event_count: i32,
    end_time: DateTime<Utc>,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE sessions SET total_events = total_events + $1, end_time = $2 WHERE id = $3"
    )
    .bind(event_count)
    .bind(end_time)
    .bind(id)
    .execute(pool)
    .await?;

    Ok(())
}

pub async fn update_segment_count(pool: &PgPool, id: Uuid) -> Result<(), AppError> {
    sqlx::query("UPDATE sessions SET segment_count = segment_count + 1 WHERE id = $1")
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn update_metadata(
    pool: &PgPool,
    id: Uuid,
    metadata: serde_json::Value,
) -> Result<(), AppError> {
    sqlx::query("UPDATE sessions SET metadata = $1 WHERE id = $2")
        .bind(metadata)
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

pub async fn set_user_identifier(
    pool: &PgPool,
    id: Uuid,
    user_identifier: &str,
) -> Result<(), AppError> {
    sqlx::query("UPDATE sessions SET user_identifier = $1 WHERE id = $2")
        .bind(user_identifier)
        .bind(id)
        .execute(pool)
        .await?;
    Ok(())
}

type Result<T, E = AppError> = std::result::Result<T, E>;
