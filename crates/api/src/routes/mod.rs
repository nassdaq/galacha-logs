pub mod admin;
pub mod ai;
pub mod auth;
pub mod projects;
pub mod events;
pub mod sessions;
pub mod credits;
pub mod webhooks;
pub mod public;
pub mod members;
pub mod notifications;
pub mod analytics;
pub mod errors;
pub mod insights;
pub mod intelligence;
pub mod renderer;

use axum::Router;
use crate::AppState;

pub fn create_router() -> Router<AppState> {
    Router::new()
        .merge(admin::router())
        .merge(auth::router())
        .merge(projects::router())
        .merge(events::router())
        .merge(sessions::router())
        .merge(credits::router())
        .merge(webhooks::router())
        .merge(public::router())
        .merge(members::router())
        .merge(notifications::router())
        .merge(analytics::router())
        .merge(errors::router())
        .merge(insights::router())
        .merge(intelligence::router())
        .merge(ai::router())
        .merge(renderer::router())
}
