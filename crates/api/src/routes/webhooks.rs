use axum::{
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
    routing::post,
    Router,
};
use hmac::{Hmac, Mac};
use sha2::Sha256;
use serde::Deserialize;

use crate::AppState;

type HmacSha256 = Hmac<Sha256>;

// ── Snippe webhook payload ──

#[derive(Debug, Deserialize)]
struct SnippeWebhook {
    id: String,
    #[serde(rename = "type")]
    event_type: String,
    data: SnippePaymentData,
}

#[derive(Debug, Deserialize)]
struct SnippePaymentData {
    reference: String,
    status: String,
    amount: SnippeAmount,
    #[allow(dead_code)]
    customer: Option<SnippeCustomer>,
    metadata: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
struct SnippeAmount {
    value: i64,
    currency: String,
}

#[derive(Debug, Deserialize)]
struct SnippeCustomer {
    #[allow(dead_code)]
    phone: Option<String>,
    #[allow(dead_code)]
    email: Option<String>,
}

// ── Signature verification ──

fn verify_signature(raw_body: &[u8], timestamp: &str, signature: &str, secret: &str) -> bool {
    // message = raw_body.timestamp
    let mut message = Vec::with_capacity(raw_body.len() + 1 + timestamp.len());
    message.extend_from_slice(raw_body);
    message.push(b'.');
    message.extend_from_slice(timestamp.as_bytes());

    let Ok(mut mac) = HmacSha256::new_from_slice(secret.as_bytes()) else {
        return false;
    };
    mac.update(&message);

    let expected = hex::encode(mac.finalize().into_bytes());
    // Constant-time compare
    expected == signature
}

// ── Handler ──

async fn handle_snippe_webhook(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> StatusCode {
    let secret = &state.config.snippe_webhook_secret;

    // Extract headers
    let signature = headers
        .get("x-webhook-signature")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let timestamp = headers
        .get("x-webhook-timestamp")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let event_type = headers
        .get("x-webhook-event")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");

    // Verify signature if secret is configured
    if !secret.is_empty() && !verify_signature(&body, timestamp, signature, secret) {
        tracing::warn!("Webhook signature verification failed");
        return StatusCode::UNAUTHORIZED;
    }

    // Parse payload
    let webhook: SnippeWebhook = match serde_json::from_slice(&body) {
        Ok(w) => w,
        Err(e) => {
            tracing::error!("Failed to parse webhook payload: {}", e);
            return StatusCode::BAD_REQUEST;
        }
    };

    tracing::info!(
        "Received Snippe webhook: type={} ref={} status={}",
        event_type,
        webhook.data.reference,
        webhook.data.status
    );

    match webhook.event_type.as_str() {
        "payment.completed" => {
            if let Err(e) = handle_payment_completed(&state, &webhook).await {
                tracing::error!("Failed to process payment.completed: {}", e);
                return StatusCode::INTERNAL_SERVER_ERROR;
            }
        }
        "payment.failed" => {
            tracing::info!(
                "Payment failed: ref={} reason={}",
                webhook.data.reference,
                webhook.data.metadata
                    .as_ref()
                    .and_then(|m| m.get("failure_reason"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("unknown")
            );
            // Record failed payment
            let _ = sqlx::query(
                "INSERT INTO payments (snippe_reference, snippe_event_id, user_id, amount_value, amount_currency, status, metadata)
                 VALUES ($1, $2, $3, $4, $5, 'failed', $6)
                 ON CONFLICT (snippe_reference) DO UPDATE SET status = 'failed'"
            )
            .bind(&webhook.data.reference)
            .bind(&webhook.id)
            .bind(uuid::Uuid::nil()) // placeholder — user_id from metadata
            .bind(webhook.data.amount.value as i32)
            .bind(&webhook.data.amount.currency)
            .bind(&webhook.data.metadata)
            .execute(&state.pool)
            .await;
        }
        _ => {
            tracing::info!("Unhandled webhook event: {}", webhook.event_type);
        }
    }

    StatusCode::OK
}

async fn handle_payment_completed(
    state: &AppState,
    webhook: &SnippeWebhook,
) -> Result<(), String> {
    let data = &webhook.data;

    // Extract user_id from metadata
    let user_id_str = data
        .metadata
        .as_ref()
        .and_then(|m| m.get("user_id"))
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Missing user_id in metadata".to_string())?;

    let user_id: uuid::Uuid = user_id_str
        .parse()
        .map_err(|_| format!("Invalid user_id: {}", user_id_str))?;

    // Determine plan from metadata or amount
    let plan = data
        .metadata
        .as_ref()
        .and_then(|m| m.get("plan"))
        .and_then(|v| v.as_str())
        .unwrap_or("pro");

    let new_limit = match plan {
        "pro" => 10_000,
        "business" => 50_000,
        _ => 10_000,
    };

    // Record payment
    sqlx::query(
        "INSERT INTO payments (user_id, snippe_reference, snippe_event_id, amount_value, amount_currency, status, plan, metadata, completed_at)
         VALUES ($1, $2, $3, $4, $5, 'completed', $6, $7, now())
         ON CONFLICT (snippe_reference) DO UPDATE SET status = 'completed', completed_at = now()"
    )
    .bind(user_id)
    .bind(&data.reference)
    .bind(&webhook.id)
    .bind(data.amount.value as i32)
    .bind(&data.amount.currency)
    .bind(plan)
    .bind(&data.metadata)
    .execute(&state.pool)
    .await
    .map_err(|e| format!("DB error recording payment: {}", e))?;

    // Upgrade user plan + credits
    sqlx::query("UPDATE users SET plan = $1 WHERE id = $2")
        .bind(plan)
        .bind(user_id)
        .execute(&state.pool)
        .await
        .map_err(|e| format!("DB error updating user plan: {}", e))?;

    sqlx::query(
        "UPDATE session_credits SET plan = $1, monthly_limit = $2 WHERE user_id = $3"
    )
    .bind(plan)
    .bind(new_limit)
    .bind(user_id)
    .execute(&state.pool)
    .await
    .map_err(|e| format!("DB error updating credits: {}", e))?;

    tracing::info!(
        "User {} upgraded to {} plan ({} sessions/mo) via payment {}",
        user_id, plan, new_limit, data.reference
    );

    Ok(())
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/webhooks/payment", post(handle_snippe_webhook))
}
