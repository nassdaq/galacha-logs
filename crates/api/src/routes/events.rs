use axum::{
    body::Bytes,
    extract::{ConnectInfo, State},
    http::HeaderMap,
    routing::post,
    Json, Router,
};
use std::net::SocketAddr;
use chrono::{Duration, Utc};
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use std::io::Read;
use crate::error::AppError;
use crate::middleware::api_key::ApiKeyProject;
use crate::models::{credit, segment, session};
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

    // ── Compute segment info (CPU, instant) ──
    let elapsed_minutes = (now - sess.start_time).num_minutes();
    let segment_num = (elapsed_minutes / 20) as i32;
    let storage_path = format!("{}/{}/{}.json.gz", project.id, sess.id, segment_num);
    let event_count = batch.events.len() as i32;
    let accepted = batch.events.len();

    // Serialize events for storage (CPU-bound, fast)
    let events_json = serde_json::to_vec(&batch.events)
        .map_err(|e| AppError::Internal(format!("Failed to serialize events: {}", e)))?;
    let compressed = compress_gzip(&events_json)?;

    // ── Segment upsert — single-query ON CONFLICT (one round trip) ──
    let seg_start = if segment_num == 0 {
        sess.start_time
    } else {
        sess.start_time + Duration::minutes(segment_num as i64 * 20)
    };
    let (seg, is_new_segment) = segment::find_or_create(
        &state.pool, sess.id, segment_num, seg_start, &storage_path,
    ).await?;

    let sess_id = sess.id;
    let seg_id = seg.id;
    let seg_compressed_size = seg.compressed_size;

    // ── Respond immediately — the SDK doesn't need to wait for storage ──
    let response = EventResponse {
        session_id: sess_id.to_string(),
        segment_id: seg_id.to_string(),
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
        let _ = session::set_user_identifier(&state.pool, sess_id, uid).await;
    }

    let pool = state.pool.clone();
    let storage = state.storage.clone();

    tokio::spawn(async move {
        // ── Storage: merge events into segment file ──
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

        let final_size = final_data.len() as i32;
        if let Err(e) = storage.store_segment(&storage_path, &final_data).await {
            tracing::error!("Failed to store segment: {:?}", e);
            return;
        }

        // ── Parallel DB updates — all independent, fire together ──
        let seg_update = segment::update_segment(
            &pool, seg_id, event_count, final_size - seg_compressed_size, now,
        );
        let sess_update = session::update_events(&pool, sess_id, event_count, now);

        // Conditionally add segment count update
        let seg_count_update = async {
            if is_new_segment {
                let _ = session::update_segment_count(&pool, sess_id).await;
            }
        };

        // Run all DB updates in parallel
        // (metadata + user_identifier already written before response)
        let _ = tokio::join!(
            seg_update,
            sess_update,
            seg_count_update,
        );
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
