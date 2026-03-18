use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct SessionSegment {
    pub id: Uuid,
    pub session_id: Uuid,
    pub sequence_num: i32,
    pub start_time: DateTime<Utc>,
    pub end_time: Option<DateTime<Utc>>,
    pub storage_path: String,
    pub event_count: i32,
    pub compressed_size: i32,
    pub created_at: DateTime<Utc>,
}

/// Returns (segment, is_new) — single-query upsert using ON CONFLICT.
/// One DB round trip instead of two.
pub async fn find_or_create(
    pool: &PgPool,
    session_id: Uuid,
    sequence_num: i32,
    start_time: DateTime<Utc>,
    storage_path: &str,
) -> Result<(SessionSegment, bool), AppError> {
    // Use xmax = 0 trick to detect if row was inserted (new) vs existing
    let row = sqlx::query_as::<_, SegmentWithFlag>(
        r#"
        INSERT INTO session_segments (session_id, sequence_num, start_time, storage_path)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (session_id, sequence_num) DO UPDATE SET session_id = session_segments.session_id
        RETURNING *, (xmax = 0) AS is_new
        "#
    )
    .bind(session_id)
    .bind(sequence_num)
    .bind(start_time)
    .bind(storage_path)
    .fetch_one(pool)
    .await?;

    let is_new = row.is_new;
    Ok((row.into_segment(), is_new))
}

#[derive(sqlx::FromRow)]
struct SegmentWithFlag {
    id: Uuid,
    session_id: Uuid,
    sequence_num: i32,
    start_time: DateTime<Utc>,
    end_time: Option<DateTime<Utc>>,
    storage_path: String,
    event_count: i32,
    compressed_size: i32,
    created_at: DateTime<Utc>,
    is_new: bool,
}

impl SegmentWithFlag {
    fn into_segment(self) -> SessionSegment {
        SessionSegment {
            id: self.id,
            session_id: self.session_id,
            sequence_num: self.sequence_num,
            start_time: self.start_time,
            end_time: self.end_time,
            storage_path: self.storage_path,
            event_count: self.event_count,
            compressed_size: self.compressed_size,
            created_at: self.created_at,
        }
    }
}

pub async fn update_segment(
    pool: &PgPool,
    id: Uuid,
    event_count: i32,
    compressed_size: i32,
    end_time: DateTime<Utc>,
) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE session_segments SET event_count = event_count + $1, compressed_size = compressed_size + $2, end_time = $3 WHERE id = $4"
    )
    .bind(event_count)
    .bind(compressed_size)
    .bind(end_time)
    .bind(id)
    .execute(pool)
    .await?;

    Ok(())
}

pub async fn list_for_session(
    pool: &PgPool,
    session_id: Uuid,
) -> Result<Vec<SessionSegment>, AppError> {
    let segments = sqlx::query_as::<_, SessionSegment>(
        "SELECT * FROM session_segments WHERE session_id = $1 ORDER BY sequence_num ASC"
    )
    .bind(session_id)
    .fetch_all(pool)
    .await?;

    Ok(segments)
}

pub async fn get_by_session_and_seq(
    pool: &PgPool,
    session_id: Uuid,
    sequence_num: i32,
) -> Result<SessionSegment, AppError> {
    sqlx::query_as::<_, SessionSegment>(
        "SELECT * FROM session_segments WHERE session_id = $1 AND sequence_num = $2"
    )
    .bind(session_id)
    .bind(sequence_num)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Segment not found".to_string()))
}
