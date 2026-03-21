use chrono::{Datelike, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct SessionCredit {
    pub id: Uuid,
    pub user_id: Uuid,
    pub plan: String,
    pub monthly_limit: i32,
    pub used_this_month: i32,
    pub reset_date: NaiveDate,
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

    let credit = sqlx::query_as::<_, SessionCredit>(
        "INSERT INTO session_credits (user_id) VALUES ($1) RETURNING *"
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?;

    Ok(credit)
}

pub async fn check_and_increment(pool: &PgPool, user_id: Uuid) -> Result<SessionCredit, AppError> {
    let mut credit = get_or_create(pool, user_id).await?;

    // Reset if past reset date
    let today = Utc::now().date_naive();
    if today >= credit.reset_date {
        let next_reset = first_of_next_month(today);
        credit = sqlx::query_as::<_, SessionCredit>(
            "UPDATE session_credits SET used_this_month = 0, reset_date = $1 WHERE user_id = $2 RETURNING *"
        )
        .bind(next_reset)
        .bind(user_id)
        .fetch_one(pool)
        .await?;
    }

    // Block if at limit
    if credit.used_this_month >= credit.monthly_limit {
        return Err(AppError::CreditExhausted);
    }

    // Increment
    let updated = sqlx::query_as::<_, SessionCredit>(
        "UPDATE session_credits SET used_this_month = used_this_month + 1 WHERE user_id = $1 RETURNING *"
    )
    .bind(user_id)
    .fetch_one(pool)
    .await?;

    Ok(updated)
}

pub async fn get_for_user(pool: &PgPool, user_id: Uuid) -> Result<SessionCredit, AppError> {
    get_or_create(pool, user_id).await
}

fn first_of_next_month(date: NaiveDate) -> NaiveDate {
    if date.month() == 12 {
        NaiveDate::from_ymd_opt(date.year() + 1, 1, 1).unwrap()
    } else {
        NaiveDate::from_ymd_opt(date.year(), date.month() + 1, 1).unwrap()
    }
}
