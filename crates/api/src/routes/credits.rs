use axum::{extract::State, routing::get, Json, Router};
use serde::Serialize;

use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::models::credit;
use crate::AppState;

#[derive(Serialize)]
struct CreditResponse {
    credits: i32,
    remaining: i32,
    used: i32,
    plan: String,
    reset_date: String,
}

async fn get_credits(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<CreditResponse>, AppError> {
    let credits = credit::get_for_user(&state.pool, auth.user_id).await?;
    let remaining = (credits.monthly_limit - credits.used_this_month).max(0);

    Ok(Json(CreditResponse {
        credits: credits.monthly_limit,
        remaining,
        used: credits.used_this_month,
        plan: credits.plan,
        reset_date: credits.reset_date.to_string(),
    }))
}

pub fn router() -> Router<AppState> {
    Router::new().route("/api/v1/credits", get(get_credits))
}
