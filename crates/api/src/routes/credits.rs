use axum::{extract::{Query, State}, routing::{get, post}, Json, Router};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::models::credit;
use crate::AppState;

#[derive(Deserialize)]
struct CreditQuery {
    project_id: Option<Uuid>,
}

#[derive(Serialize)]
struct CreditResponse {
    // Pay-as-you-go breakdown
    granted: i32,       // free/admin-given credits
    purchased: i32,     // paid credits
    total: i32,         // granted + purchased
    used: i32,          // total sessions consumed
    remaining: i32,     // total - used
    plan: String,
    // Legacy field names (for backwards compat with older dashboard clients)
    credits: i32,       // = total (alias)
}

async fn get_credits(
    State(state): State<AppState>,
    auth: AuthUser,
    Query(query): Query<CreditQuery>,
) -> Result<Json<CreditResponse>, AppError> {
    // If project_id is provided, return the project OWNER's credits (for shared projects)
    let target_user_id = if let Some(pid) = query.project_id {
        let proj = crate::models::project::find_by_id(&state.pool, pid, auth.user_id).await?;
        proj.user_id
    } else {
        auth.user_id
    };

    let c = credit::get_for_user(&state.pool, target_user_id).await?;
    let total = c.total();
    let remaining = c.remaining();

    Ok(Json(CreditResponse {
        granted: c.granted_credits,
        purchased: c.purchased_credits,
        total,
        used: c.used_total,
        remaining,
        plan: c.plan,
        credits: total, // legacy alias
    }))
}

// ── Purchase sessions ──

#[derive(Deserialize)]
struct PurchaseRequest {
    sessions: i32,       // how many sessions to buy
    phone: String,       // mobile money phone number
    payment_type: Option<String>, // "mobile" | "card" | "dynamic-qr"
    email: Option<String>,       // for card payments
    name: Option<String>,        // for card payments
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
    // Sliding scale: more sessions = cheaper per session
    // Interpolate between breakpoints:
    //   250 → TZS 4.00    1,000 → TZS 3.50
    //   5,000 → TZS 3.00  10,000 → TZS 2.50
    //   50,000 → TZS 2.00 100,000 → TZS 1.50
    let breakpoints: &[(f64, f64)] = &[
        (250.0, 4.0),
        (1_000.0, 3.5),
        (5_000.0, 3.0),
        (10_000.0, 2.5),
        (50_000.0, 2.0),
        (100_000.0, 1.5),
    ];

    let s = sessions as f64;
    let rate = if s <= breakpoints[0].0 {
        breakpoints[0].1
    } else if s >= breakpoints[breakpoints.len() - 1].0 {
        breakpoints[breakpoints.len() - 1].1
    } else {
        let mut r = breakpoints[0].1;
        for i in 0..breakpoints.len() - 1 {
            let (s_a, r_a) = breakpoints[i];
            let (s_b, r_b) = breakpoints[i + 1];
            if s >= s_a && s <= s_b {
                let t = (s - s_a) / (s_b - s_a);
                r = r_a + t * (r_b - r_a);
                break;
            }
        }
        r
    };

    (s * rate).round() as i64
}

async fn purchase_sessions(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(body): Json<PurchaseRequest>,
) -> Result<Json<PurchaseResponse>, AppError> {
    if body.sessions < 250 {
        return Err(AppError::BadRequest("Minimum purchase is 250 sessions".to_string()));
    }

    if body.sessions > 100_000 {
        return Err(AppError::BadRequest("For 100K+ sessions contact hello@galacha.me".to_string()));
    }

    let api_key = &state.config.snippe_api_key;
    if api_key.is_empty() {
        return Err(AppError::Internal("Payment not configured".to_string()));
    }

    let amount = calculate_price(body.sessions);
    let payment_type = body.payment_type.as_deref().unwrap_or("mobile");

    // Get real user info from DB
    let user_row: Option<(String, Option<String>)> = sqlx::query_as(
        "SELECT email, display_name FROM users WHERE id = $1"
    )
    .bind(auth.user_id)
    .fetch_optional(&state.pool)
    .await?;

    let (user_email, user_name) = user_row.unwrap_or_default();
    let phone_digits = body.phone.chars().filter(|c| c.is_ascii_digit()).collect::<String>();

    // Card: use provided email/name from form, fallback to DB, then phone-based
    let (cust_email, cust_firstname) = if payment_type == "card" {
        (
            body.email.clone()
                .filter(|e| !e.is_empty())
                .unwrap_or_else(|| if user_email.is_empty() { format!("{}@galacha.me", phone_digits) } else { user_email }),
            body.name.clone()
                .filter(|n| !n.is_empty())
                .unwrap_or_else(|| user_name.unwrap_or_else(|| format!("{}user", phone_digits))),
        )
    } else {
        (format!("{}@galacha.me", phone_digits), format!("{}user", phone_digits))
    };

    let webhook_url = format!(
        "{}/webhooks/payment",
        std::env::var("API_PUBLIC_URL").unwrap_or_else(|_| "https://api.galacha.me".to_string())
    );

    let frontend_url = std::env::var("FRONTEND_URL").unwrap_or_else(|_| "https://galacha.me".to_string());
    let client = reqwest::Client::new();

    let mut details = serde_json::json!({
        "amount": amount,
        "currency": "TZS"
    });
    if payment_type == "card" {
        details["redirect_url"] = serde_json::json!(format!("{}/upgrade?status=success", frontend_url));
        details["cancel_url"] = serde_json::json!(format!("{}/upgrade?status=cancelled", frontend_url));
    }

    let mut customer = serde_json::json!({
        "firstname": cust_firstname,
        "lastname": "User",
        "email": cust_email
    });
    if payment_type == "card" {
        customer["address"] = serde_json::json!("Tanzania");
        customer["city"] = serde_json::json!("Tanzania");
        customer["state"] = serde_json::json!("TZ");
        customer["postcode"] = serde_json::json!("00000");
        customer["country"] = serde_json::json!("TZ");
    }

    let snippe_body = serde_json::json!({
        "payment_type": payment_type,
        "details": details,
        "phone_number": body.phone.trim_start_matches('+'),
        "customer": customer,
        "webhook_url": webhook_url,
        "metadata": {
            "user_id": auth.user_id.to_string(),
            "sessions": body.sessions,
            "plan": "topup"
        }
    });

    tracing::info!("Snippe request body: {}", serde_json::to_string(&snippe_body).unwrap_or_default());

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
        // Parse Snippe error message for user
        let msg = serde_json::from_str::<serde_json::Value>(&error_text)
            .ok()
            .and_then(|v| v["message"].as_str().map(|s| s.to_string()))
            .unwrap_or_else(|| format!("Payment failed ({})", status));
        return Err(AppError::BadRequest(msg));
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
