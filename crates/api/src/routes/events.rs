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
use base64::Engine;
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
    pub user_traits: Option<serde_json::Value>,
    pub timestamp: Option<i64>,
    pub platform: Option<String>,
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
    let active_backend = state.storage.active_name().await;
    let (sess, is_new_session) = session::find_or_create(
        &state.pool,
        project.id,
        &batch.visitor_id,
        batch.session_id.as_deref(),
        &active_backend,
        now,
    ).await?;

    // Credit charging rules (only charge when session is visible in dashboard):
    // 1. Batch must bring metadata — session_meta event OR mobile platform set
    //    (matches the dashboard's visibility filter)
    // 2. Session must not have already been charged — i.e. its stored metadata
    //    is still empty (brand new session OR existing session without metadata yet)
    // 3. Same visitor must not have had another visible session in the last 30 min
    //    — prevents double-charging when users close/reopen the app
    let batch_has_metadata = batch.platform.is_some()
        || batch.events.iter().any(|e| {
            e.get("type").and_then(|v| v.as_str()) == Some("session_meta")
        });

    if batch_has_metadata {
        // Only charge if the session's CURRENT stored metadata is empty.
        // is_new_session=true → obviously empty. Otherwise check DB explicitly.
        let should_charge = if is_new_session {
            true
        } else {
            sqlx::query_scalar::<_, bool>(
                "SELECT (metadata->>'userAgent' IS NULL AND metadata->>'platform' IS NULL)
                 FROM sessions WHERE id = $1"
            )
            .bind(sess.id)
            .fetch_one(&state.pool)
            .await
            .unwrap_or(false)
        };

        if should_charge {
            // Dedupe: same visitor + same 30-min window = one credit
            let recent_visible_session: bool = sqlx::query_scalar(
                "SELECT EXISTS(
                    SELECT 1 FROM sessions
                    WHERE project_id = $1
                      AND visitor_id = $2
                      AND id != $3
                      AND start_time > $4
                      AND (metadata->>'userAgent' IS NOT NULL OR metadata->>'platform' IS NOT NULL)
                )"
            )
            .bind(project.id)
            .bind(&batch.visitor_id)
            .bind(sess.id)
            .bind(now - chrono::Duration::minutes(30))
            .fetch_one(&state.pool)
            .await
            .unwrap_or(false);

            if !recent_visible_session {
                credit::check_and_increment(&state.pool, project.user_id).await?;
            } else {
                tracing::info!(
                    visitor_id = %batch.visitor_id,
                    session_id = %sess.id,
                    "Skipping credit — visitor had a visible session in last 30 min"
                );
            }
        }
    }

    // ── Storage path — chunked append per session ──
    let session_dir = format!("{}/{}", project.id, sess.id);
    let event_count = batch.events.len() as i32;
    let accepted = batch.events.len();

    // Serialize this batch's events (CPU-bound, fast)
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

    // Inject platform into metadata for mobile SDKs
    let session_meta = session_meta.map(|mut meta| {
        if let (Some(platform), Some(obj)) = (&batch.platform, meta.as_object_mut()) {
            if matches!(platform.as_str(), "react-native" | "flutter" | "swift" | "kotlin") {
                obj.insert("platform".to_string(), serde_json::Value::String(platform.clone()));
            }
        }
        meta
    });

    // ── Write metadata + user_identifier BEFORE responding ──
    // For mobile SDKs: if no session_meta but batch.platform is set, create minimal metadata
    let session_meta = match session_meta {
        Some(meta) => Some(meta),
        None if batch.platform.is_some() => {
            let mut meta = serde_json::json!({});
            if let Some(ref platform) = batch.platform {
                meta["platform"] = serde_json::Value::String(platform.clone());
            }
            // Extract device info from session_meta event (RN format: nested under "device")
            if let Some(device_meta) = batch.events.iter().find(|e| {
                e.get("type").and_then(|v| v.as_str()) == Some("session_meta")
            }) {
                if let Some(device) = device_meta.get("device") {
                    if let Some(obj) = meta.as_object_mut() {
                        // Flatten device info into top-level metadata
                        if let Some(d) = device.as_object() {
                            for (k, v) in d {
                                obj.insert(k.clone(), v.clone());
                            }
                        }
                        obj.insert("platform".to_string(), serde_json::Value::String(batch.platform.clone().unwrap_or_default()));
                    }
                }
            }
            // GeoIP from client IP
            match state.geoip.lookup(&client_ip) {
                Some(geo) => {
                    if let Some(obj) = meta.as_object_mut() {
                        if let Some(city) = &geo.city { obj.insert("city".to_string(), serde_json::Value::String(city.clone())); }
                        if let Some(country) = &geo.country { obj.insert("country".to_string(), serde_json::Value::String(country.clone())); }
                        if let Some(code) = &geo.country_code { obj.insert("countryCode".to_string(), serde_json::Value::String(code.clone())); }
                    }
                }
                None => {}
            }
            Some(meta)
        }
        None => None,
    };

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
    let js_errors: Vec<_> = batch.events.iter().filter(|e| {
        e.get("type").and_then(|v| v.as_str()) == Some("js_error")
    }).collect();
    let error_count = js_errors.len() as i32;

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

    // Extract performance metrics
    let perf_event = batch.events.iter().find(|e| {
        e.get("type").and_then(|v| v.as_str()) == Some("performance")
    }).cloned();

    // Extract scroll depth events
    let scroll_events: Vec<_> = batch.events.iter().filter(|e| {
        e.get("type").and_then(|v| v.as_str()) == Some("scroll_depth")
    }).cloned().collect();

    // Extract rage click events
    let rage_events: Vec<_> = batch.events.iter().filter(|e| {
        e.get("type").and_then(|v| v.as_str()) == Some("rage_click")
    }).cloned().collect();

    // Extract click events for heatmap (from rrweb incremental snapshots with source=2)
    let click_events: Vec<_> = batch.events.iter().filter(|e| {
        // rrweb click events: type=3 (incremental), data.source=2 (mouseInteraction), data.type=2 (click)
        if e.get("type").and_then(|v| v.as_i64()) == Some(3) {
            if let Some(data) = e.get("data") {
                return data.get("source").and_then(|v| v.as_i64()) == Some(2) &&
                       data.get("type").and_then(|v| v.as_i64()) == Some(2);
            }
        }
        // Also capture our custom mouse_click_detail events
        e.get("type").and_then(|v| v.as_str()) == Some("mouse_click_detail")
    }).cloned().collect();

    let pool = state.pool.clone();
    let storage = state.storage.clone();
    let project_id = project.id;

    // Clone error data for background task
    let js_errors: Vec<serde_json::Value> = js_errors.into_iter().cloned().collect();

    // Screen frame data stays inline in events for now (base64 encoded).
    // Future optimization: extract to separate storage for bandwidth savings.

    let session_dir_bg = session_dir.clone();
    tokio::spawn(async move {
        // ── Storage: append chunk (O(batch_size), no read-modify-write) ──
        let chunk_size = compressed.len() as i64;
        if let Err(e) = storage.append_chunk(&session_dir_bg, &compressed).await {
            tracing::error!("Failed to store event chunk: {:?}", e);
            return;
        }

        // Update session event count
        let _ = session::update_events(&pool, sess_id, event_count, now).await;
        // Increment storage bytes (not overwrite)
        let _ = sqlx::query(
            "UPDATE sessions SET storage_bytes = COALESCE(storage_bytes, 0) + $1 WHERE id = $2"
        ).bind(chunk_size).bind(sess_id).execute(&pool).await;

        // Update session metrics and store errors
        if error_count > 0 {
            let _ = sqlx::query(
                "UPDATE sessions SET error_count = error_count + $1 WHERE id = $2"
            ).bind(error_count).bind(sess_id).execute(&pool).await;

            // Store individual errors for querying
            for error in &js_errors {
                let message = error.get("message").and_then(|v| v.as_str())
                    .filter(|m| !m.is_empty())
                    .unwrap_or("Script error");
                let source = error.get("source").and_then(|v| v.as_str());
                let lineno = error.get("lineno").and_then(|v| v.as_i64()).map(|v| v as i32);
                let colno = error.get("colno").and_then(|v| v.as_i64()).map(|v| v as i32);
                let stack = error.get("stack").and_then(|v| v.as_str());
                let ts = error.get("timestamp").and_then(|v| v.as_i64())
                    .and_then(chrono::DateTime::from_timestamp_millis)
                    .unwrap_or(now);

                let _ = sqlx::query(
                    "INSERT INTO errors (project_id, session_id, message, source, lineno, colno, stack, timestamp)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)"
                )
                .bind(project_id)
                .bind(sess_id)
                .bind(message)
                .bind(source)
                .bind(lineno)
                .bind(colno)
                .bind(stack)
                .bind(ts)
                .execute(&pool).await;
            }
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

        // Store performance metrics (Core Web Vitals)
        if let Some(perf) = perf_event {
            let lcp = perf.get("lcp").and_then(|v| v.as_f64()).map(|v| v as f32);
            let fid = perf.get("fid").and_then(|v| v.as_f64()).map(|v| v as f32);
            let cls = perf.get("cls").and_then(|v| v.as_f64()).map(|v| v as f32);
            let fcp = perf.get("fcp").and_then(|v| v.as_f64()).map(|v| v as f32);
            let ttfb = perf.get("ttfb").and_then(|v| v.as_f64()).map(|v| v as f32);
            let dom_load = perf.get("domLoad").and_then(|v| v.as_f64()).map(|v| v as f32);
            let window_load = perf.get("windowLoad").and_then(|v| v.as_f64()).map(|v| v as f32);

            let _ = sqlx::query(
                "INSERT INTO performance_metrics (session_id, project_id, lcp, fid, cls, fcp, ttfb, dom_load, window_load)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                 ON CONFLICT (session_id) DO UPDATE SET
                 lcp = COALESCE(EXCLUDED.lcp, performance_metrics.lcp),
                 fid = COALESCE(EXCLUDED.fid, performance_metrics.fid),
                 cls = COALESCE(EXCLUDED.cls, performance_metrics.cls),
                 fcp = COALESCE(EXCLUDED.fcp, performance_metrics.fcp),
                 ttfb = COALESCE(EXCLUDED.ttfb, performance_metrics.ttfb),
                 dom_load = COALESCE(EXCLUDED.dom_load, performance_metrics.dom_load),
                 window_load = COALESCE(EXCLUDED.window_load, performance_metrics.window_load)"
            )
            .bind(sess_id).bind(project_id)
            .bind(lcp).bind(fid).bind(cls).bind(fcp).bind(ttfb).bind(dom_load).bind(window_load)
            .execute(&pool).await;
        }

        // Store scroll depth milestones
        for scroll in &scroll_events {
            let depth = scroll.get("depth").and_then(|v| v.as_i64()).unwrap_or(0);
            let url = scroll.get("url").and_then(|v| v.as_str()).unwrap_or("");

            let _ = sqlx::query(
                "INSERT INTO scroll_depth (session_id, project_id, url, depth_25, depth_50, depth_75, depth_100)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)
                 ON CONFLICT DO NOTHING"
            )
            .bind(sess_id).bind(project_id).bind(url)
            .bind(depth >= 25).bind(depth >= 50).bind(depth >= 75).bind(depth >= 100)
            .execute(&pool).await;
        }

        // Store rage clicks
        for rage in &rage_events {
            let x = rage.get("x").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
            let y = rage.get("y").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
            let clicks = rage.get("clicks").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
            let target = rage.get("target").and_then(|v| v.as_str());
            let ts = rage.get("timestamp").and_then(|v| v.as_i64())
                .and_then(chrono::DateTime::from_timestamp_millis)
                .unwrap_or(now);

            let _ = sqlx::query(
                "INSERT INTO rage_clicks (session_id, project_id, x, y, clicks, target, timestamp)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)"
            )
            .bind(sess_id).bind(project_id).bind(x).bind(y).bind(clicks).bind(target).bind(ts)
            .execute(&pool).await;
        }

        // Store click heatmap data
        for click in &click_events {
            let (x, y) = if let Some(data) = click.get("data") {
                // rrweb format
                (data.get("x").and_then(|v| v.as_i64()).unwrap_or(0) as i32,
                 data.get("y").and_then(|v| v.as_i64()).unwrap_or(0) as i32)
            } else {
                // Our custom format
                (click.get("x").and_then(|v| v.as_i64()).unwrap_or(0) as i32,
                 click.get("y").and_then(|v| v.as_i64()).unwrap_or(0) as i32)
            };
            let ts = click.get("timestamp").and_then(|v| v.as_i64())
                .and_then(chrono::DateTime::from_timestamp_millis)
                .unwrap_or(now);

            let _ = sqlx::query(
                "INSERT INTO click_heatmap (session_id, project_id, url, x, y, timestamp)
                 VALUES ($1, $2, $3, $4, $5, $6)"
            )
            .bind(sess_id).bind(project_id).bind("").bind(x).bind(y).bind(ts)
            .execute(&pool).await;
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
