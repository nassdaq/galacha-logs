use axum::{
    extract::State,
    routing::{get, post},
    Json, Router,
};
use serde::Serialize;

use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::models::notification;
use crate::AppState;

#[derive(Serialize)]
struct NotificationsResponse {
    notifications: Vec<notification::Notification>,
    unread: i64,
}

/// GET /api/v1/notifications — list + unread count
async fn list_notifications(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<NotificationsResponse>, AppError> {
    let (notifs, unread) = tokio::join!(
        notification::list_recent(&state.pool, auth.user_id),
        notification::unread_count(&state.pool, auth.user_id),
    );

    Ok(Json(NotificationsResponse {
        notifications: notifs?,
        unread: unread?,
    }))
}

/// POST /api/v1/notifications/read — mark all as read
async fn mark_read(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<serde_json::Value>, AppError> {
    notification::mark_all_read(&state.pool, auth.user_id).await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/notifications", get(list_notifications))
        .route("/api/v1/notifications/read", post(mark_read))
}
