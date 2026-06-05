use std::sync::Arc;

// Use jemalloc as the global allocator on non-MSVC targets. The server runs
// on Linux, and jemalloc returns freed pages to the OS — keeping long-running
// RSS close to the live set, even after bursty allocations from the
// intelligence pipeline.
#[cfg(not(target_env = "msvc"))]
#[global_allocator]
static GLOBAL: tikv_jemallocator::Jemalloc = tikv_jemallocator::Jemalloc;

use axum::extract::DefaultBodyLimit;
use axum::http::Method;
use sqlx::postgres::PgPoolOptions;
use tower_http::compression::CompressionLayer;
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;
use tracing_subscriber::EnvFilter;

mod config;
mod error;
pub mod geoip;
pub mod intelligence;
mod middleware;
mod models;
mod routes;
mod storage;
pub mod video;

use config::Config;
use geoip::GeoIpLookup;
use intelligence::LlmBackend;
use middleware::rate_limit::RateLimiter;
use storage::{Storage, StorageRouter};

#[derive(Clone)]
pub struct AppState {
    pub pool: sqlx::PgPool,
    pub config: Config,
    pub storage: StorageRouter,
    pub rate_limiter: RateLimiter,
    pub geoip: Arc<GeoIpLookup>,
    pub llm: LlmBackend,
}

/// Delete sessions older than 5 min that have no userAgent AND no platform in metadata (zombies).
/// Sessions from mobile SDKs have `platform` but no `userAgent` — they must NOT be deleted.
async fn cleanup_zombie_sessions(pool: &sqlx::PgPool, storage: &StorageRouter) -> Result<usize, Box<dyn std::error::Error + Send + Sync>> {
    use storage::StorageBackend;

    let rows: Vec<(uuid::Uuid, uuid::Uuid)> = sqlx::query_as(
        "SELECT id, project_id FROM sessions WHERE metadata->>'userAgent' IS NULL AND metadata->>'platform' IS NULL AND start_time < NOW() - INTERVAL '5 minutes'"
    )
    .fetch_all(pool)
    .await?;

    if rows.is_empty() {
        return Ok(0);
    }

    let ids: Vec<uuid::Uuid> = rows.iter().map(|r| r.0).collect();

    // Delete session storage directories
    for (sid, pid) in &rows {
        let session_dir = format!("{}/{}", pid, sid);
        let _ = storage.delete_dir(&session_dir).await;
    }

    // Delete from DB
    sqlx::query("DELETE FROM session_segments WHERE session_id = ANY($1)")
        .bind(&ids)
        .execute(pool)
        .await?;
    sqlx::query("DELETE FROM sessions WHERE id = ANY($1)")
        .bind(&ids)
        .execute(pool)
        .await?;

    Ok(ids.len())
}

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();

    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env().add_directive("galacha_api=debug".parse().unwrap()))
        .init();

    let config = Config::from_env();

    let pool = PgPoolOptions::new()
        .max_connections(10) // mobile SDKs flush frequently — need headroom
        .connect_with(
            config.database_url.parse::<sqlx::postgres::PgConnectOptions>()
                .expect("Invalid DATABASE_URL")
                .statement_cache_capacity(0)
        )
        .await
        .expect("Failed to connect to database");

    tracing::info!("Connected to database");

    // Run migrations
    sqlx::migrate!("../../migrations")
        .run(&pool)
        .await
        .expect("Failed to run migrations");

    tracing::info!("Migrations complete");

    // Storage: build router from env-configured backends (R2, Local) + DB-configured MinIO.
    // Active backend is read from storage_settings (admin-toggleable at runtime).
    let settings = models::storage_setting::load(&pool)
        .await
        .expect("Failed to load storage_settings");

    let r2_storage: Option<Storage> = if config.use_r2() {
        tracing::info!(bucket = %config.r2_bucket.as_ref().unwrap(), "R2 backend configured");
        Some(
            Storage::r2(
                config.r2_account_id.as_ref().unwrap(),
                config.r2_access_key_id.as_ref().unwrap(),
                config.r2_secret_access_key.as_ref().unwrap(),
                config.r2_bucket.as_ref().unwrap(),
            )
            .await
            .expect("Failed to initialize R2 storage"),
        )
    } else {
        None
    };

    let minio_storage: Option<Storage> = if settings.minio_configured() {
        tracing::info!(
            endpoint = %settings.minio_endpoint.as_ref().unwrap(),
            bucket   = %settings.minio_bucket.as_ref().unwrap(),
            "MinIO backend configured"
        );
        match Storage::s3(
            settings.minio_endpoint.as_ref().unwrap(),
            &settings.minio_region,
            settings.minio_access_key.as_ref().unwrap(),
            settings.minio_secret_key.as_ref().unwrap(),
            settings.minio_bucket.as_ref().unwrap(),
        )
        .await
        {
            Ok(s) => Some(s),
            Err(e) => {
                tracing::error!(error = ?e, "MinIO init failed — falling back without it");
                None
            }
        }
    } else {
        None
    };

    // Local FS is always available as a safety net for the read-fallback chain.
    let local_storage = Storage::local(&config.storage_path);

    let active = settings.active_backend.clone();
    tracing::info!(active = %active, "Storage router initialised");

    let storage = StorageRouter::new(r2_storage, minio_storage, Some(local_storage), active);

    let rate_limiter = RateLimiter::new(1000, 60); // 1000 requests per 60 seconds per API key
    let geoip = Arc::new(GeoIpLookup::new(&config.geoip_db_path));

    // CORS
    let cors = CorsLayer::new()
        .allow_origin(tower_http::cors::Any)
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::PATCH, Method::DELETE, Method::OPTIONS])
        .allow_headers([
            "content-type".parse().unwrap(),
            "authorization".parse().unwrap(),
            "x-api-key".parse().unwrap(),
            "content-encoding".parse().unwrap(),
        ]);

    let llm_backend = intelligence::LlmBackend::from_env();
    tracing::info!(
        llm_enabled = llm_backend.enabled(),
        "intelligence LLM backend initialised"
    );

    let state = AppState {
        pool,
        config: config.clone(),
        storage,
        rate_limiter,
        geoip,
        llm: llm_backend.clone(),
    };

    // Background: clean zombie sessions every 10 min + evict stale rate limiter keys
    {
        let pool = state.pool.clone();
        let storage = state.storage.clone();
        let rl = state.rate_limiter.clone();
        tokio::spawn(async move {
            loop {
                tokio::time::sleep(tokio::time::Duration::from_secs(600)).await;
                rl.evict_stale();
                match cleanup_zombie_sessions(&pool, &storage).await {
                    Ok(n) if n > 0 => tracing::info!("Cleaned up {} zombie sessions", n),
                    Err(e) => tracing::error!("Zombie cleanup failed: {:?}", e),
                    _ => {}
                }
                // Return crashed-renderer rows to the queue.
                match crate::models::session::requeue_stale_renders(&pool).await {
                    Ok(n) if n > 0 => tracing::warn!("Requeued {} stale render jobs", n),
                    Err(e) => tracing::error!("Requeue stale renders failed: {:?}", e),
                    _ => {}
                }
                // Auto-enqueue high-signal sessions for rendering.
                match crate::models::session::eager_enqueue_signal_sessions(&pool).await {
                    Ok(n) if n > 0 => tracing::info!("Eager-enqueued {} sessions for render", n),
                    Err(e) => tracing::error!("Eager enqueue failed: {:?}", e),
                    _ => {}
                }
            }
        });
    }

    // Background: intelligence pipeline worker — reads pending sessions,
    // runs trace → features → classify → persist, updates session_buckets.
    intelligence::worker::spawn(state.pool.clone(), state.storage.clone(), state.llm.clone());

    let app = routes::create_router()
        .with_state(state)
        .layer(DefaultBodyLimit::max(50 * 1024 * 1024)) // 50MB — mobile batches with base64 frames
        .layer(CompressionLayer::new()) // gzip/deflate/br response compression
        .layer(TraceLayer::new_for_http())
        .layer(cors);

    let addr = format!("0.0.0.0:{}", config.port);
    tracing::info!("Starting server on {}", addr);

    let listener = tokio::net::TcpListener::bind(&addr)
        .await
        .expect("Failed to bind");

    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .await
    .expect("Server failed");
}
