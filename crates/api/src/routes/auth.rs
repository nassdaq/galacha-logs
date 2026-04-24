use axum::{
    extract::{Query, State},
    response::Redirect,
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};

use crate::error::AppError;
use crate::middleware::auth::create_token;
use crate::models::credit;
use crate::models::member;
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

// ── Email/password auth (kept for existing users) ──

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

    let hashed = found_user.hashed_password.as_deref()
        .ok_or_else(|| AppError::Unauthorized("This account uses GitHub login".to_string()))?;

    let parsed_hash = PasswordHash::new(hashed)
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

// ── GitHub OAuth ──

/// GET /api/v1/auth/github — redirect user to GitHub authorization page
async fn github_redirect(State(state): State<AppState>) -> Result<Redirect, AppError> {
    let client_id = &state.config.github_client_id;
    if client_id.is_empty() {
        return Err(AppError::Internal("GitHub OAuth not configured".to_string()));
    }

    let redirect_uri = format!(
        "{}/api/v1/auth/github/callback",
        // Use the API's own URL (derive from frontend_url pattern)
        std::env::var("API_PUBLIC_URL").unwrap_or_else(|_| {
            format!("http://localhost:{}", state.config.port)
        })
    );

    let url = format!(
        "https://github.com/login/oauth/authorize?client_id={}&redirect_uri={}&scope=user:email",
        client_id,
        urlencoding::encode(&redirect_uri),
    );

    Ok(Redirect::temporary(&url))
}

#[derive(Deserialize)]
struct GithubCallbackQuery {
    code: String,
}

#[derive(Deserialize)]
struct GithubTokenResponse {
    access_token: String,
}

#[derive(Deserialize)]
struct GithubUser {
    id: i64,
    login: String,
    email: Option<String>,
    avatar_url: Option<String>,
    name: Option<String>,
}

#[derive(Deserialize)]
struct GithubEmail {
    email: String,
    primary: bool,
    verified: bool,
}

/// GET /api/v1/auth/github/callback?code=XXX — exchange code for token, create/find user
async fn github_callback(
    State(state): State<AppState>,
    Query(query): Query<GithubCallbackQuery>,
) -> Result<Redirect, AppError> {
    let client_id = &state.config.github_client_id;
    let client_secret = &state.config.github_client_secret;

    // 1. Exchange code for access token
    let http = reqwest::Client::new();
    let token_res = http
        .post("https://github.com/login/oauth/access_token")
        .header("Accept", "application/json")
        .json(&serde_json::json!({
            "client_id": client_id,
            "client_secret": client_secret,
            "code": query.code,
        }))
        .send()
        .await
        .map_err(|e| AppError::Internal(format!("GitHub token exchange failed: {}", e)))?;

    let token_body: GithubTokenResponse = token_res
        .json()
        .await
        .map_err(|e| AppError::Internal(format!("Failed to parse GitHub token response: {}", e)))?;

    // 2. Fetch GitHub user profile
    let gh_user: GithubUser = http
        .get("https://api.github.com/user")
        .header("Authorization", format!("Bearer {}", token_body.access_token))
        .header("User-Agent", "Galacha-Logs")
        .send()
        .await
        .map_err(|e| AppError::Internal(format!("Failed to fetch GitHub user: {}", e)))?
        .json()
        .await
        .map_err(|e| AppError::Internal(format!("Failed to parse GitHub user: {}", e)))?;

    // 3. Get email — use public email, or fetch from /user/emails
    let email = if let Some(ref e) = gh_user.email {
        e.clone()
    } else {
        let emails: Vec<GithubEmail> = http
            .get("https://api.github.com/user/emails")
            .header("Authorization", format!("Bearer {}", token_body.access_token))
            .header("User-Agent", "Galacha-Logs")
            .send()
            .await
            .map_err(|e| AppError::Internal(format!("Failed to fetch GitHub emails: {}", e)))?
            .json()
            .await
            .map_err(|e| AppError::Internal(format!("Failed to parse GitHub emails: {}", e)))?;

        emails
            .iter()
            .find(|e| e.primary && e.verified)
            .or_else(|| emails.iter().find(|e| e.verified))
            .map(|e| e.email.clone())
            .ok_or_else(|| AppError::BadRequest("No verified email found on GitHub account".to_string()))?
    };

    let display_name = gh_user.name.unwrap_or_else(|| gh_user.login.clone());
    let avatar_url = gh_user.avatar_url.unwrap_or_default();

    // 4. Find or create user
    let db_user = user::find_or_create_github_user(
        &state.pool,
        gh_user.id,
        &email,
        &display_name,
        &avatar_url,
    )
    .await?;

    // 5. Auto-accept any pending team invites (match by email OR GitHub username)
    let accepted = member::auto_accept_pending(&state.pool, db_user.id, &email, Some(&gh_user.login), Some(&display_name)).await.unwrap_or(0);
    if accepted > 0 {
        tracing::info!(user_id = %db_user.id, email = %email, accepted, "Auto-accepted pending team invites");
    }

    // 6. Create JWT
    let jwt = create_token(db_user.id, &state.config.jwt_secret)?;

    // 6. Redirect to frontend callback page with token in query
    let frontend = &state.config.frontend_url;
    let redirect_url = format!(
        "{}/auth/callback?token={}&user_id={}&email={}&name={}&avatar_url={}",
        frontend,
        urlencoding::encode(&jwt),
        db_user.id,
        urlencoding::encode(&db_user.email),
        urlencoding::encode(&display_name),
        urlencoding::encode(&avatar_url),
    );

    Ok(Redirect::temporary(&redirect_url))
}

// ── Google OAuth ──

/// GET /api/v1/auth/google — redirect user to Google authorization page
async fn google_redirect(State(state): State<AppState>) -> Result<Redirect, AppError> {
    let client_id = &state.config.google_client_id;
    if client_id.is_empty() {
        return Err(AppError::Internal("Google OAuth not configured".to_string()));
    }

    let redirect_uri = format!(
        "{}/api/v1/auth/google/callback",
        std::env::var("API_PUBLIC_URL").unwrap_or_else(|_| {
            format!("http://localhost:{}", state.config.port)
        })
    );

    let url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&access_type=online&prompt=select_account",
        urlencoding::encode(client_id),
        urlencoding::encode(&redirect_uri),
        urlencoding::encode("openid email profile"),
    );

    Ok(Redirect::temporary(&url))
}

#[derive(Deserialize)]
struct GoogleCallbackQuery {
    code: String,
}

#[derive(Deserialize)]
struct GoogleTokenResponse {
    access_token: String,
}

#[derive(Deserialize)]
struct GoogleUserinfo {
    sub: String,
    email: String,
    #[serde(default)]
    email_verified: bool,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    picture: Option<String>,
}

/// GET /api/v1/auth/google/callback?code=XXX — exchange code, create/find user
async fn google_callback(
    State(state): State<AppState>,
    Query(query): Query<GoogleCallbackQuery>,
) -> Result<Redirect, AppError> {
    let client_id = &state.config.google_client_id;
    let client_secret = &state.config.google_client_secret;
    if client_id.is_empty() || client_secret.is_empty() {
        return Err(AppError::Internal("Google OAuth not configured".to_string()));
    }

    let redirect_uri = format!(
        "{}/api/v1/auth/google/callback",
        std::env::var("API_PUBLIC_URL").unwrap_or_else(|_| {
            format!("http://localhost:{}", state.config.port)
        })
    );

    // 1. Exchange code for access token (form-encoded per Google spec)
    let http = reqwest::Client::new();
    let token_res = http
        .post("https://oauth2.googleapis.com/token")
        .header("Accept", "application/json")
        .form(&[
            ("client_id", client_id.as_str()),
            ("client_secret", client_secret.as_str()),
            ("code", query.code.as_str()),
            ("grant_type", "authorization_code"),
            ("redirect_uri", redirect_uri.as_str()),
        ])
        .send()
        .await
        .map_err(|e| AppError::Internal(format!("Google token exchange failed: {}", e)))?;

    let status = token_res.status();
    if !status.is_success() {
        let body = token_res.text().await.unwrap_or_default();
        return Err(AppError::Internal(format!(
            "Google token exchange returned {}: {}",
            status, body
        )));
    }

    let token_body: GoogleTokenResponse = token_res
        .json()
        .await
        .map_err(|e| AppError::Internal(format!("Failed to parse Google token response: {}", e)))?;

    // 2. Fetch userinfo
    let ui: GoogleUserinfo = http
        .get("https://www.googleapis.com/oauth2/v3/userinfo")
        .header("Authorization", format!("Bearer {}", token_body.access_token))
        .send()
        .await
        .map_err(|e| AppError::Internal(format!("Failed to fetch Google userinfo: {}", e)))?
        .json()
        .await
        .map_err(|e| AppError::Internal(format!("Failed to parse Google userinfo: {}", e)))?;

    if !ui.email_verified {
        return Err(AppError::BadRequest(
            "Google account email is not verified".to_string(),
        ));
    }

    let display_name = ui.name.clone().unwrap_or_else(|| ui.email.clone());
    let avatar_url = ui.picture.clone().unwrap_or_default();

    // 3. Find or create user
    let db_user = user::find_or_create_google_user(
        &state.pool,
        &ui.sub,
        &ui.email,
        &display_name,
        &avatar_url,
    )
    .await?;

    // 4. Auto-accept pending team invites (email-only for Google)
    let accepted = member::auto_accept_pending(
        &state.pool,
        db_user.id,
        &ui.email,
        None,
        Some(&display_name),
    )
    .await
    .unwrap_or(0);
    if accepted > 0 {
        tracing::info!(user_id = %db_user.id, email = %ui.email, accepted, "Auto-accepted pending team invites");
    }

    // 5. Create JWT
    let jwt = create_token(db_user.id, &state.config.jwt_secret)?;

    // 6. Redirect to frontend callback page
    let frontend = &state.config.frontend_url;
    let redirect_url = format!(
        "{}/auth/callback?token={}&user_id={}&email={}&name={}&avatar_url={}",
        frontend,
        urlencoding::encode(&jwt),
        db_user.id,
        urlencoding::encode(&db_user.email),
        urlencoding::encode(&display_name),
        urlencoding::encode(&avatar_url),
    );

    Ok(Redirect::temporary(&redirect_url))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/auth/register", post(register))
        .route("/api/v1/auth/login", post(login))
        .route("/api/v1/auth/github", get(github_redirect))
        .route("/api/v1/auth/github/callback", get(github_callback))
        .route("/api/v1/auth/google", get(google_redirect))
        .route("/api/v1/auth/google/callback", get(google_callback))
}
