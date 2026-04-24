use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;
use crate::models::credit;

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct User {
    pub id: Uuid,
    pub email: String,
    #[serde(skip_serializing)]
    pub hashed_password: Option<String>,
    pub plan: String,
    pub created_at: DateTime<Utc>,
    pub github_id: Option<i64>,
    pub avatar_url: Option<String>,
    pub display_name: Option<String>,
    pub google_id: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct CreateUserRequest {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

pub async fn create_user(pool: &PgPool, email: &str, hashed_password: &str) -> Result<User, AppError> {
    let user = sqlx::query_as::<_, User>(
        "INSERT INTO users (email, hashed_password) VALUES ($1, $2) RETURNING *"
    )
    .bind(email)
    .bind(hashed_password)
    .fetch_one(pool)
    .await
    .map_err(|e| match e {
        sqlx::Error::Database(ref db_err) if db_err.constraint() == Some("users_email_key") => {
            AppError::Conflict("Email already registered".to_string())
        }
        _ => AppError::Internal(e.to_string()),
    })?;

    Ok(user)
}

pub async fn find_by_email(pool: &PgPool, email: &str) -> Result<User, AppError> {
    sqlx::query_as::<_, User>("SELECT * FROM users WHERE email = $1")
        .bind(email)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| AppError::NotFound("User not found".to_string()))
}

pub async fn find_by_id(pool: &PgPool, id: Uuid) -> Result<User, AppError> {
    sqlx::query_as::<_, User>("SELECT * FROM users WHERE id = $1")
        .bind(id)
        .fetch_optional(pool)
        .await?
        .ok_or_else(|| AppError::NotFound("User not found".to_string()))
}

/// Find user by GitHub ID, or by email (to link existing account), or create new.
/// Auto-creates session credits for new users.
pub async fn find_or_create_github_user(
    pool: &PgPool,
    github_id: i64,
    email: &str,
    display_name: &str,
    avatar_url: &str,
) -> Result<User, AppError> {
    // 1. Try by github_id (returning user)
    if let Some(user) = sqlx::query_as::<_, User>("SELECT * FROM users WHERE github_id = $1")
        .bind(github_id)
        .fetch_optional(pool)
        .await?
    {
        // Update avatar/name in case they changed on GitHub
        let _ = sqlx::query(
            "UPDATE users SET avatar_url = $1, display_name = $2 WHERE id = $3"
        )
        .bind(avatar_url)
        .bind(display_name)
        .bind(user.id)
        .execute(pool)
        .await;

        return Ok(user);
    }

    // 2. Try by email (link existing email/password account to GitHub)
    if let Some(user) = sqlx::query_as::<_, User>("SELECT * FROM users WHERE email = $1")
        .bind(email)
        .fetch_optional(pool)
        .await?
    {
        // Link GitHub to existing account
        let updated = sqlx::query_as::<_, User>(
            "UPDATE users SET github_id = $1, avatar_url = $2, display_name = $3 WHERE id = $4 RETURNING *"
        )
        .bind(github_id)
        .bind(avatar_url)
        .bind(display_name)
        .bind(user.id)
        .fetch_one(pool)
        .await?;

        return Ok(updated);
    }

    // 3. Create new user (no password — GitHub-only)
    let user = sqlx::query_as::<_, User>(
        "INSERT INTO users (email, github_id, avatar_url, display_name) VALUES ($1, $2, $3, $4) RETURNING *"
    )
    .bind(email)
    .bind(github_id)
    .bind(avatar_url)
    .bind(display_name)
    .fetch_one(pool)
    .await
    .map_err(|e| AppError::Internal(format!("Failed to create GitHub user: {}", e)))?;

    // Auto-create session credits
    credit::get_or_create(pool, user.id).await?;

    Ok(user)
}

/// Find user by Google ID, or by email (to link existing account), or create new.
/// Auto-creates session credits for new users.
pub async fn find_or_create_google_user(
    pool: &PgPool,
    google_id: &str,
    email: &str,
    display_name: &str,
    avatar_url: &str,
) -> Result<User, AppError> {
    // 1. Try by google_id (returning user)
    if let Some(user) = sqlx::query_as::<_, User>("SELECT * FROM users WHERE google_id = $1")
        .bind(google_id)
        .fetch_optional(pool)
        .await?
    {
        let _ = sqlx::query(
            "UPDATE users SET avatar_url = $1, display_name = $2 WHERE id = $3"
        )
        .bind(avatar_url)
        .bind(display_name)
        .bind(user.id)
        .execute(pool)
        .await;

        return Ok(user);
    }

    // 2. Try by email (link existing account to Google)
    if let Some(user) = sqlx::query_as::<_, User>("SELECT * FROM users WHERE email = $1")
        .bind(email)
        .fetch_optional(pool)
        .await?
    {
        let updated = sqlx::query_as::<_, User>(
            "UPDATE users SET google_id = $1, avatar_url = COALESCE(NULLIF($2, ''), avatar_url), display_name = COALESCE(NULLIF($3, ''), display_name) WHERE id = $4 RETURNING *"
        )
        .bind(google_id)
        .bind(avatar_url)
        .bind(display_name)
        .bind(user.id)
        .fetch_one(pool)
        .await?;

        return Ok(updated);
    }

    // 3. Create new user (no password — Google-only)
    let user = sqlx::query_as::<_, User>(
        "INSERT INTO users (email, google_id, avatar_url, display_name) VALUES ($1, $2, $3, $4) RETURNING *"
    )
    .bind(email)
    .bind(google_id)
    .bind(avatar_url)
    .bind(display_name)
    .fetch_one(pool)
    .await
    .map_err(|e| AppError::Internal(format!("Failed to create Google user: {}", e)))?;

    credit::get_or_create(pool, user.id).await?;

    Ok(user)
}
