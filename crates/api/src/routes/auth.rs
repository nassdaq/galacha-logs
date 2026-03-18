use axum::{extract::State, routing::post, Json, Router};
use serde::Serialize;

use crate::error::AppError;
use crate::middleware::auth::create_token;
use crate::models::credit;
use crate::models::user::{self, CreateUserRequest, LoginRequest};
use crate::AppState;

use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};

#[derive(Serialize)]
struct AuthResponse {
    token: String,
    user_id: String,
    email: String,
}

async fn register(
    State(state): State<AppState>,
    Json(body): Json<CreateUserRequest>,
) -> Result<Json<AuthResponse>, AppError> {
    if body.email.is_empty() || body.password.is_empty() {
        return Err(AppError::BadRequest("Email and password are required".to_string()));
    }

    if body.password.len() < 8 {
        return Err(AppError::BadRequest("Password must be at least 8 characters".to_string()));
    }

    let salt = SaltString::generate(&mut OsRng);
    let hashed = Argon2::default()
        .hash_password(body.password.as_bytes(), &salt)
        .map_err(|e| AppError::Internal(format!("Failed to hash password: {}", e)))?
        .to_string();

    let new_user = user::create_user(&state.pool, &body.email, &hashed).await?;

    // Create session credits for the new user
    credit::get_or_create(&state.pool, new_user.id).await?;

    let token = create_token(new_user.id, &state.config.jwt_secret)?;

    Ok(Json(AuthResponse {
        token,
        user_id: new_user.id.to_string(),
        email: new_user.email,
    }))
}

async fn login(
    State(state): State<AppState>,
    Json(body): Json<LoginRequest>,
) -> Result<Json<AuthResponse>, AppError> {
    let found_user = user::find_by_email(&state.pool, &body.email).await?;

    let parsed_hash = PasswordHash::new(&found_user.hashed_password)
        .map_err(|e| AppError::Internal(format!("Failed to parse hash: {}", e)))?;

    Argon2::default()
        .verify_password(body.password.as_bytes(), &parsed_hash)
        .map_err(|_| AppError::Unauthorized("Invalid email or password".to_string()))?;

    let token = create_token(found_user.id, &state.config.jwt_secret)?;

    Ok(Json(AuthResponse {
        token,
        user_id: found_user.id.to_string(),
        email: found_user.email,
    }))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/auth/register", post(register))
        .route("/api/v1/auth/login", post(login))
}
