use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;
use crate::AppState;
use crate::error::AppError;

#[derive(Serialize)]
struct PlatformStats {
    total_sessions: i64,
    total_events: i64,
    total_users: i64,
}

async fn platform_stats(
    State(state): State<AppState>,
) -> Result<Json<PlatformStats>, AppError> {
    let row = sqlx::query_as::<_, (i64, i64, i64)>(
        "SELECT
            (SELECT COUNT(*) FROM sessions) AS total_sessions,
            (SELECT COALESCE(SUM(event_count)::bigint, 0) FROM sessions) AS total_events,
            (SELECT COUNT(*) FROM users) AS total_users"
    )
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(PlatformStats {
        total_sessions: row.0,
        total_events: row.1,
        total_users: row.2,
    }))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/public/stats", get(platform_stats))
}
