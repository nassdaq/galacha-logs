use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

/// Pay-as-you-go credit model with two buckets:
///   - `granted_credits`   → admin-given (free trial, compensation, etc.)
///   - `purchased_credits` → paid via webhook
///   - `used_total`        → total consumed (never resets)
///
/// Remaining = `granted_credits + purchased_credits - used_total`.
/// No monthly recursion — credits persist until consumed.
///
/// Legacy columns (`monthly_limit`, `used_this_month`, `reset_date`) remain in
/// the schema for backwards compat but are unused by new code.
#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct SessionCredit {
    pub id: Uuid,
    pub user_id: Uuid,
    pub plan: String,
    pub granted_credits: i32,
    pub purchased_credits: i32,
    pub used_total: i32,
    // Legacy — kept for schema compat, ignored by new logic
    pub monthly_limit: i32,
    pub used_this_month: i32,
    pub reset_date: NaiveDate,
}

impl SessionCredit {
    pub fn total(&self) -> i32 {
        self.granted_credits + self.purchased_credits
    }

    pub fn remaining(&self) -> i32 {
        (self.total() - self.used_total).max(0)
    }
}

pub async fn get_or_create(pool: &PgPool, user_id: Uuid) -> Result<SessionCredit, AppError> {
    let existing = sqlx::query_as::<_, SessionCredit>(
        "SELECT * FROM session_credits WHERE user_id = $1"
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?;

    if let Some(credit) = existing {
        return Ok(credit);
    }

    // New users get 2000 granted (one-time trial), 0 purchased. No reset.
    let credit = sqlx::query_as::<_, SessionCredit>(
        "INSERT INTO session_credits (user_id) VALUES ($1) RETURNING *"
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?;

    Ok(credit)
}

/// Check that the user has remaining balance, then increment used_total by 1.
pub async fn check_and_increment(pool: &PgPool, user_id: Uuid) -> Result<SessionCredit, AppError> {
    let credit = get_or_create(pool, user_id).await?;

    if credit.used_total >= credit.total() {
        return Err(AppError::CreditExhausted);
    }

    let updated = sqlx::query_as::<_, SessionCredit>(
        "UPDATE session_credits SET used_total = used_total + 1 WHERE user_id = $1 RETURNING *"
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?;

    Ok(updated)
}

/// Admin: grant additional credits (compensation, trial extension, etc.)
pub async fn grant_credits(pool: &PgPool, user_id: Uuid, amount: i32) -> Result<SessionCredit, AppError> {
    get_or_create(pool, user_id).await?; // ensure row exists

    let updated = sqlx::query_as::<_, SessionCredit>(
        "UPDATE session_credits
         SET granted_credits = granted_credits + $1
         WHERE user_id = $2
         RETURNING *"
    )
    .bind(amount)
    .bind(user_id)
    .fetch_one(pool)
    .await?;

    Ok(updated)
}

/// Webhook: add purchased credits after successful payment.
pub async fn add_purchased(pool: &PgPool, user_id: Uuid, amount: i32) -> Result<SessionCredit, AppError> {
    get_or_create(pool, user_id).await?;

    let updated = sqlx::query_as::<_, SessionCredit>(
        "UPDATE session_credits
         SET purchased_credits = purchased_credits + $1
         WHERE user_id = $2
         RETURNING *"
    )
    .bind(amount)
    .bind(user_id)
    .fetch_one(pool)
    .await?;

    Ok(updated)
}

pub async fn get_for_user(pool: &PgPool, user_id: Uuid) -> Result<SessionCredit, AppError> {
    get_or_create(pool, user_id).await
}
