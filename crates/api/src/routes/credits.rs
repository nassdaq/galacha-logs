use axum::{extract::State, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};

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

// ── Purchase sessions ──

#[derive(Deserialize)]
struct PurchaseRequest {
    sessions: i32,       // how many sessions to buy
    phone: String,       // mobile money phone number
    payment_type: Option<String>, // "mobile" | "card" | "dynamic-qr"
}

#[derive(Serialize)]
struct PurchaseResponse {
    reference: String,
    status: String,
    amount: i64,
    currency: String,
    // For card payments
    payment_url: Option<String>,
    // For QR payments
    payment_qr_code: Option<String>,
}

fn calculate_price(sessions: i32) -> i64 {
    // Tiered pricing:
    // Free:    0 – 2,000     → TZS 0 (already included)
    // Starter: 2,001 – 10,000 → TZS 4/session
    // Growth:  10,001 – 50,000 → TZS 3/session
    // Scale:   50,001+         → TZS 2/session
    let mut remaining = sessions;
    let mut total: i64 = 0;

    // Starter tier (up to 8,000 sessions at TZS 4)
    let starter = remaining.min(8_000);
    total += starter as i64 * 4;
    remaining -= starter;

    if remaining <= 0 {
        return total;
    }

    // Growth tier (up to 40,000 sessions at TZS 3)
    let growth = remaining.min(40_000);
    total += growth as i64 * 3;
    remaining -= growth;

    if remaining <= 0 {
        return total;
    }

    // Scale tier (remaining at TZS 2)
    total += remaining as i64 * 2;

    total
}

async fn purchase_sessions(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(body): Json<PurchaseRequest>,
) -> Result<Json<PurchaseResponse>, AppError> {
    if body.sessions < 500 {
        return Err(AppError::BadRequest("Minimum purchase is 500 sessions".to_string()));
    }

    if body.sessions > 99_999 {
        return Err(AppError::BadRequest("For 100K+ sessions contact hello@galacha.me".to_string()));
    }

    let api_key = &state.config.snippe_api_key;
    if api_key.is_empty() {
        return Err(AppError::Internal("Payment not configured".to_string()));
    }

    let amount = calculate_price(body.sessions);
    let payment_type = body.payment_type.as_deref().unwrap_or("mobile");

    // Get user email for receipt
    let user_email: Option<String> = sqlx::query_scalar("SELECT email FROM users WHERE id = $1")
        .bind(auth.user_id)
        .fetch_optional(&state.pool)
        .await?;

    let webhook_url = format!(
        "{}/webhooks/payment",
        std::env::var("API_PUBLIC_URL").unwrap_or_else(|_| "https://api.galacha.me".to_string())
    );

    // Create Snippe payment
    let client = reqwest::Client::new();
    let snippe_body = serde_json::json!({
        "amount": amount,
        "currency": "TZS",
        "payment_type": payment_type,
        "phone": body.phone,
        "email": user_email.unwrap_or_default(),
        "webhook_url": webhook_url,
        "metadata": {
            "user_id": auth.user_id.to_string(),
            "sessions": body.sessions,
            "plan": "topup"
        }
    });

    let resp = client
        .post("https://api.snippe.sh/v1/payments")
        .header("Authorization", format!("Bearer {}", api_key))
        .header("Content-Type", "application/json")
        .header("Idempotency-Key", format!("{}-{}", auth.user_id, chrono::Utc::now().timestamp()))
        .json(&snippe_body)
        .send()
        .await
        .map_err(|e| AppError::Internal(format!("Payment request failed: {}", e)))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let error_text = resp.text().await.unwrap_or_default();
        tracing::error!("Snippe API error {}: {}", status, error_text);
        return Err(AppError::Internal(format!("Payment provider error: {}", status)));
    }

    let snippe_resp: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| AppError::Internal(format!("Invalid payment response: {}", e)))?;

    let data = &snippe_resp["data"];
    let reference = data["reference"].as_str().unwrap_or("").to_string();

    // Record pending payment
    let _ = sqlx::query(
        "INSERT INTO payments (user_id, snippe_reference, amount_value, amount_currency, status, plan, metadata)
         VALUES ($1, $2, $3, 'TZS', 'pending', 'topup', $4)
         ON CONFLICT (snippe_reference) DO NOTHING"
    )
    .bind(auth.user_id)
    .bind(&reference)
    .bind(amount as i32)
    .bind(serde_json::json!({ "sessions": body.sessions }))
    .execute(&state.pool)
    .await;

    Ok(Json(PurchaseResponse {
        reference,
        status: data["status"].as_str().unwrap_or("pending").to_string(),
        amount,
        currency: "TZS".to_string(),
        payment_url: data["payment_url"].as_str().map(|s| s.to_string()),
        payment_qr_code: data["payment_qr_code"].as_str().map(|s| s.to_string()),
    }))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/credits", get(get_credits))
        .route("/api/v1/credits/purchase", post(purchase_sessions))
}
