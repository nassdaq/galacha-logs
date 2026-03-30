use axum::{
    body::Bytes,
    extract::{ConnectInfo, State},
    http::HeaderMap,
    routing::post,
    Json, Router,
};
use std::net::SocketAddr;
use chrono::Utc;
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use std::io::Read;
use crate::error::AppError;
use crate::middleware::api_key::ApiKeyProject;
use crate::models::{credit, session};
use crate::storage::StorageBackend;
use crate::AppState;

#[derive(Debug, Deserialize)]
pub struct EventBatch {
    pub session_id: Option<String>,
    pub visitor_id: String,
    pub events: Vec<serde_json::Value>,
    pub user_identifier: Option<String>,
    pub timestamp: Option<i64>,
}

#[derive(Serialize)]
struct EventResponse {
    session_id: String,
    segment_id: String,
    accepted: usize,
}

async fn collect_events(
    State(state): State<AppState>,
    api_key_project: ApiKeyProject,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<EventResponse>, AppError> {
    // ── Parse request (CPU-bound, fast) ──
    let json_bytes = if headers
        .get("content-encoding")
        .and_then(|v| v.to_str().ok())
        .map(|v| v.eq_ignore_ascii_case("gzip"))
        .unwrap_or(false)
    {
        decompress_gzip(&body)?
    } else {
        body.to_vec()
    };

    // Temporary: log raw batch keys to debug identifier issue
    if let Ok(raw) = serde_json::from_slice::<serde_json::Value>(&json_bytes) {
        let keys: Vec<&str> = raw.as_object().map(|o| o.keys().map(|k| k.as_str()).collect()).unwrap_or_default();
        if keys.iter().any(|k| k.contains("identifier") || k.contains("trait")) {
            tracing::info!("BATCH HAS IDENTIFIER — keys: {:?}, user_identifier: {:?}, user_traits: {:?}",
                keys, raw.get("user_identifier"), raw.get("user_traits"));
        }
    }

    let batch: EventBatch = serde_json::from_slice(&json_bytes)
        .map_err(|e| AppError::BadRequest(format!("Invalid JSON: {}", e)))?;
    let project = api_key_project.project;
    let now = Utc::now();

    if batch.events.is_empty() {
        return Err(AppError::BadRequest("No events provided".to_string()));
    }

    // Rate limit check (in-memory, instant)
    if !state.rate_limiter.check(&project.api_key) {
        return Err(AppError::RateLimited);
    }

    // ── Critical path: session + credit check (must block) ──
    // Uses SDK session_id directly — close window = session over.
    let (sess, is_new_session) = session::find_or_create(
        &state.pool,
        project.id,
        &batch.visitor_id,
        batch.session_id.as_deref(),
        now,
    ).await?;

    // Credit check only for new sessions (blocks to enforce quota)
    if is_new_session {
        credit::check_and_increment(&state.pool, project.user_id).await?;
    }

    // ── Storage path — one file per session (no segments) ──
    let storage_path = format!("{}/{}/events.json.gz", project.id, sess.id);
    let event_count = batch.events.len() as i32;
    let accepted = batch.events.len();

    // Serialize events for storage (CPU-bound, fast)
    let events_json = serde_json::to_vec(&batch.events)
        .map_err(|e| AppError::Internal(format!("Failed to serialize events: {}", e)))?;
    let compressed = compress_gzip(&events_json)?;

    let sess_id = sess.id;

    // ── Respond immediately — the SDK doesn't need to wait for storage ──
    let response = EventResponse {
        session_id: sess_id.to_string(),
        segment_id: sess_id.to_string(), // kept for SDK compatibility
        accepted,
    };

    // ── Background: storage I/O + DB updates (non-blocking) ──
    // Extract client IP — check multiple proxy headers (tunnels, CDNs, load balancers)
    let client_ip = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(',').next())
        .map(|s| s.trim().to_string())
        .or_else(|| {
            headers
                .get("x-real-ip")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.trim().to_string())
        })
        .or_else(|| {
            // Cloudflare / tunnel services
            headers
                .get("cf-connecting-ip")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.trim().to_string())
        })
        .or_else(|| {
            headers
                .get("true-client-ip")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.trim().to_string())
        })
        .unwrap_or_else(|| addr.ip().to_string());

    // Extract session_meta + GeoIP before spawn (geoip lookup is sync, fast via mmap)
    tracing::info!(
        client_ip = %client_ip,
        event_types = ?batch.events.iter()
            .filter_map(|e| e.get("type").and_then(|v| v.as_str()).map(String::from))
            .collect::<Vec<_>>(),
        "Processing event batch"
    );

    let session_meta = batch.events.iter().find(|e| {
        e.get("type").and_then(|v| v.as_str()) == Some("session_meta")
    }).map(|event| {
        let mut meta = event.clone();
        if let Some(obj) = meta.as_object_mut() {
            obj.insert("ip".to_string(), serde_json::Value::String(client_ip.clone()));

            // GeoIP lookup
            match state.geoip.lookup(&client_ip) {
                Some(geo) => {
                    tracing::info!(
                        ip = %client_ip,
                        city = ?geo.city,
                        country = ?geo.country,
                        code = ?geo.country_code,
                        "GeoIP resolved"
                    );
                    if let Some(city) = &geo.city {
                        obj.insert("city".to_string(), serde_json::Value::String(city.clone()));
                    }
                    if let Some(country) = &geo.country {
                        obj.insert("country".to_string(), serde_json::Value::String(country.clone()));
                    }
                    if let Some(code) = &geo.country_code {
                        obj.insert("countryCode".to_string(), serde_json::Value::String(code.clone()));
                    }
                    if let Some(region) = &geo.region {
                        obj.insert("region".to_string(), serde_json::Value::String(region.clone()));
                    }
                    if let (Some(lat), Some(lon)) = (geo.latitude, geo.longitude) {
                        obj.insert("latitude".to_string(), serde_json::json!(lat));
                        obj.insert("longitude".to_string(), serde_json::json!(lon));
                    }
                }
                None => {
                    tracing::warn!(ip = %client_ip, "GeoIP lookup returned None — IP not in database or private IP");
                }
            }

            // Log the timezone from SDK (this is the fallback for location)
            if let Some(tz) = obj.get("timezone") {
                tracing::info!(timezone = ?tz, "SDK timezone present in session_meta");
            }
        }
        meta
    });

    // ── Write metadata + user_identifier BEFORE responding ──
    // These are tiny DB updates (~1ms each) and ensure the dashboard
    // always shows location/device info immediately after recording.
    match &session_meta {
        Some(meta) => {
            tracing::info!(session_id = %sess_id, "Storing session metadata with keys: {:?}",
                meta.as_object().map(|o| o.keys().collect::<Vec<_>>()).unwrap_or_default()
            );
            let _ = session::update_metadata(&state.pool, sess_id, meta.clone()).await;
        }
        None => {
            tracing::warn!(
                session_id = %sess_id,
                batch_event_count = batch.events.len(),
                "No session_meta event found in batch — metadata NOT stored"
            );
        }
    }
    if let Some(ref uid) = batch.user_identifier {
        tracing::info!(session_id = %sess_id, identifier = %uid, "Setting user identifier");
        if let Err(e) = session::set_user_identifier(&state.pool, sess_id, uid).await {
            tracing::error!(session_id = %sess_id, error = ?e, "Failed to set user identifier");
        }
    }

    // ── Extract session metrics from events ──
    let error_count = batch.events.iter().filter(|e| {
        e.get("type").and_then(|v| v.as_str()) == Some("js_error")
    }).count() as i32;

    let has_interaction = batch.events.iter().any(|e| {
        matches!(
            e.get("type").and_then(|v| v.as_str()),
            Some("mouse_click_detail") | Some("input") | Some("scroll")
        )
    });
    let first_interaction_ts = if has_interaction {
        batch.events.iter().find_map(|e| {
            let t = e.get("type").and_then(|v| v.as_str())?;
            if matches!(t, "mouse_click_detail" | "input" | "scroll") {
                e.get("timestamp").and_then(|v| v.as_i64())
            } else {
                None
            }
        })
    } else {
        None
    };

    let transfer_bytes: i64 = batch.events.iter().filter_map(|e| {
        if e.get("type").and_then(|v| v.as_str()) == Some("network_request") {
            e.get("responseSize").and_then(|v| v.as_i64())
                .or_else(|| e.get("response_size").and_then(|v| v.as_i64()))
        } else {
            None
        }
    }).sum();

    let pool = state.pool.clone();
    let storage = state.storage.clone();

    tokio::spawn(async move {
        // ── Storage: merge events into single session file ──
        let existing_data = storage.read_segment(&storage_path).await.ok();
        let final_data = if let Some(existing) = existing_data {
            match decompress_gzip(&existing) {
                Ok(decompressed) => {
                    match serde_json::from_slice::<Vec<serde_json::Value>>(&decompressed) {
                        Ok(mut existing_events) => {
                            existing_events.extend(batch.events);
                            match serde_json::to_vec(&existing_events) {
                                Ok(merged) => compress_gzip(&merged).unwrap_or(compressed),
                                Err(_) => compressed,
                            }
                        }
                        Err(_) => compressed,
                    }
                }
                Err(_) => compressed,
            }
        } else {
            compressed
        };

        if let Err(e) = storage.store_segment(&storage_path, &final_data).await {
            tracing::error!("Failed to store events: {:?}", e);
            return;
        }

        // Update session event count + storage size
        let _ = session::update_events(&pool, sess_id, event_count, now).await;
        let _ = sqlx::query(
            "UPDATE sessions SET storage_bytes = $1 WHERE id = $2"
        ).bind(final_data.len() as i64).bind(sess_id).execute(&pool).await;

        // Update session metrics
        if error_count > 0 {
            let _ = sqlx::query(
                "UPDATE sessions SET error_count = error_count + $1 WHERE id = $2"
            ).bind(error_count).bind(sess_id).execute(&pool).await;
        }
        if let Some(ts) = first_interaction_ts {
            // Only set if not already set (first interaction)
            let interaction_time = chrono::DateTime::from_timestamp_millis(ts);
            if let Some(t) = interaction_time {
                let _ = sqlx::query(
                    "UPDATE sessions SET first_interaction_at = $1 WHERE id = $2 AND first_interaction_at IS NULL"
                ).bind(t).bind(sess_id).execute(&pool).await;
            }
        }
        if transfer_bytes > 0 {
            let _ = sqlx::query(
                "UPDATE sessions SET total_transfer_bytes = total_transfer_bytes + $1 WHERE id = $2"
            ).bind(transfer_bytes).bind(sess_id).execute(&pool).await;
        }
    });

    Ok(Json(response))
}

fn compress_gzip(data: &[u8]) -> Result<Vec<u8>, AppError> {
    use flate2::write::GzEncoder;
    use flate2::Compression;
    use std::io::Write;

    let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
    encoder
        .write_all(data)
        .map_err(|e| AppError::Internal(format!("Compression failed: {}", e)))?;
    encoder
        .finish()
        .map_err(|e| AppError::Internal(format!("Compression finish failed: {}", e)))
}

fn decompress_gzip(data: &[u8]) -> Result<Vec<u8>, AppError> {
    let mut decoder = GzDecoder::new(data);
    let mut decompressed = Vec::new();
    decoder
        .read_to_end(&mut decompressed)
        .map_err(|e| AppError::Internal(format!("Decompression failed: {}", e)))?;
    Ok(decompressed)
}

pub fn router() -> Router<AppState> {
    Router::new().route("/api/v1/events", post(collect_events))
}
