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
    #[sqlx(default)]
    pub storage_backend: String,
    #[sqlx(default)]
    pub replay_video_path: Option<String>,
    #[sqlx(default)]
    pub replay_meta_path: Option<String>,
    #[sqlx(default)]
    pub render_state: Option<String>,
    #[sqlx(default)]
    pub rendered_at: Option<DateTime<Utc>>,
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
///
/// `storage_backend` is stamped only on INSERT so chunks for this session can
/// always be read back from the backend they were written to, regardless of
/// whether an admin later flips the active backend.
pub async fn find_or_create(
    pool: &PgPool,
    project_id: Uuid,
    visitor_id: &str,
    sdk_session_id: Option<&str>,
    storage_backend: &str,
    now: DateTime<Utc>,
) -> Result<(Session, bool), AppError> {
    if let Some(sid) = sdk_session_id {
        if let Ok(session_uuid) = Uuid::parse_str(sid) {
            let row = sqlx::query_as::<_, SessionWithFlag>(
                r#"
                WITH existing AS (
                    SELECT *, false AS is_new FROM sessions
                    WHERE id = $1
                    LIMIT 1
                ),
                inserted AS (
                    INSERT INTO sessions (id, project_id, visitor_id, start_time, storage_backend)
                    SELECT $1, $2, $3, $4, $5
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
            .bind(storage_backend)
            .fetch_one(pool)
            .await?;

            let is_new = row.is_new;
            return Ok((row.into_session(), is_new));
        }
    }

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
            INSERT INTO sessions (project_id, visitor_id, start_time, storage_backend)
            SELECT $1, $2, $4, $5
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
    .bind(storage_backend)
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
    #[sqlx(default)]
    storage_backend: String,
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
            storage_backend: self.storage_backend,
            replay_video_path: None,
            replay_meta_path: None,
            render_state: None,
            rendered_at: None,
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

    // Only surface sessions whose HLS replay has finished rendering — the
    // renderer service processes the queue at its own pace; unprocessed
    // sessions stay hidden from the dashboard list.
    let count_fut = sqlx::query_as::<_, (i64,)>(
        "SELECT COUNT(*) FROM sessions
         WHERE project_id = $1
           AND render_state = 'done'
           AND (metadata->>'userAgent' IS NOT NULL OR metadata->>'platform' IS NOT NULL)"
    )
    .bind(project_id)
    .fetch_one(pool);

    let list_fut = sqlx::query_as::<_, Session>(
        "SELECT * FROM sessions
         WHERE project_id = $1
           AND render_state = 'done'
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
           AND render_state = 'done'
           AND (metadata->>'userAgent' IS NOT NULL OR metadata->>'platform' IS NOT NULL)
           AND (user_identifier ILIKE $2 OR metadata::text ILIKE $2)"
    )
    .bind(project_id)
    .bind(&pattern)
    .fetch_one(pool);

    let list_fut = sqlx::query_as::<_, Session>(
        "SELECT * FROM sessions
         WHERE project_id = $1
           AND render_state = 'done'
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

// ─────────────────────────── Replay-render queue ───────────────────────────
//
// The renderer service (services/renderer) atomically claims one job at a
// time via `claim_next_render_job`. A claim flips render_state from
// 'pending' to 'rendering' and stamps render_claimed_at — any other worker
// that wakes up sees no pending rows and idles. If the renderer crashes
// mid-job, `requeue_stale_renders` returns its row to pending so another
// attempt can pick it up.

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct RenderJob {
    pub id: Uuid,
    pub project_id: Uuid,
    pub storage_backend: String,
    pub start_time: DateTime<Utc>,
    pub end_time: Option<DateTime<Utc>>,
    pub metadata: serde_json::Value,
}

/// Mark a session as awaiting render. Idempotent — only transitions from
/// NULL or 'failed' so already-rendered/in-flight rows stay put.
pub async fn enqueue_render(pool: &PgPool, id: Uuid) -> Result<()> {
    sqlx::query(
        "UPDATE sessions
            SET render_state = 'pending'
          WHERE id = $1
            AND (render_state IS NULL OR render_state = 'failed')"
    )
    .bind(id)
    .execute(pool)
    .await?;
    Ok(())
}

/// Atomic claim — flips one pending row to 'rendering' and returns the
/// renderer-relevant columns. SKIP LOCKED so concurrent workers don't fight.
pub async fn claim_next_render_job(pool: &PgPool) -> Result<Option<RenderJob>> {
    let row = sqlx::query_as::<_, RenderJob>(
        r#"
        UPDATE sessions
           SET render_state      = 'rendering',
               render_claimed_at = NOW(),
               render_attempts   = render_attempts + 1
         WHERE id = (
             SELECT id FROM sessions
              WHERE render_state = 'pending'
                AND render_attempts < 3
              ORDER BY start_time ASC
              LIMIT 1
              FOR UPDATE SKIP LOCKED
         )
        RETURNING id, project_id, storage_backend, start_time, end_time, metadata
        "#
    )
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn complete_render_job(
    pool: &PgPool,
    id: Uuid,
    video_path: &str,
    meta_path: &str,
) -> Result<()> {
    sqlx::query(
        "UPDATE sessions
            SET render_state      = 'done',
                replay_video_path = $2,
                replay_meta_path  = $3,
                rendered_at       = NOW(),
                render_error      = NULL
          WHERE id = $1"
    )
    .bind(id)
    .bind(video_path)
    .bind(meta_path)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn fail_render_job(pool: &PgPool, id: Uuid, error: &str) -> Result<()> {
    sqlx::query(
        "UPDATE sessions
            SET render_state = 'failed',
                render_error = $2
          WHERE id = $1"
    )
    .bind(id)
    .bind(error)
    .execute(pool)
    .await?;
    Ok(())
}

/// Return 'rendering' jobs back to 'pending' if claimed >15 minutes ago.
/// Called periodically by the api's housekeeping loop — covers renderer
/// crashes that leave rows stuck.
pub async fn requeue_stale_renders(pool: &PgPool) -> Result<u64> {
    let res = sqlx::query(
        "UPDATE sessions
            SET render_state = 'pending'
          WHERE render_state = 'rendering'
            AND render_claimed_at < NOW() - INTERVAL '15 minutes'"
    )
    .execute(pool)
    .await?;
    Ok(res.rows_affected())
}

/// Eager queueing — schedule a render for every ended session within the
/// rolling 7-day window. The dashboard hides anything not yet `done`, so
/// we want all sessions to flow through the renderer at our own pace
/// regardless of signal. Idempotent. Skips zombies (no userAgent + no
/// platform) and sessions whose chunks never made it to storage.
///
/// Capped at 100 per tick (housekeeping runs every 10 min → 600/hour).
/// The 7-day window prevents a one-time stampede across years of legacy
/// data; anything older is queued lazily on first dashboard click instead.
pub async fn eager_enqueue_signal_sessions(pool: &PgPool) -> Result<u64> {
    let res = sqlx::query(
        "UPDATE sessions
            SET render_state = 'pending'
          WHERE id IN (
              SELECT id FROM sessions
               WHERE render_state IS NULL
                 AND end_time IS NOT NULL
                 AND end_time < NOW() - INTERVAL '1 minute'
                 AND end_time > NOW() - INTERVAL '7 days'
                 AND storage_bytes > 0
                 AND (
                     metadata->>'userAgent' IS NOT NULL
                     OR metadata->>'platform' IS NOT NULL
                 )
               ORDER BY end_time DESC
               LIMIT 100
          )"
    )
    .execute(pool)
    .await?;
    Ok(res.rows_affected())
}
