use std::sync::Arc;

use axum::http::Method;
use sqlx::postgres::PgPoolOptions;
use tower_http::compression::CompressionLayer;
use tower_http::cors::CorsLayer;
use tower_http::trace::TraceLayer;
use tracing_subscriber::EnvFilter;

mod config;
mod error;
pub mod geoip;
mod middleware;
mod models;
mod routes;
mod storage;

use config::Config;
use geoip::GeoIpLookup;
use middleware::rate_limit::RateLimiter;
use storage::fs::LocalStorage;

#[derive(Clone)]
pub struct AppState {
    pub pool: sqlx::PgPool,
    pub config: Config,
    pub storage: Arc<LocalStorage>,
    pub rate_limiter: RateLimiter,
    pub geoip: Arc<GeoIpLookup>,
}

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();

    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::from_default_env().add_directive("galacha_api=debug".parse().unwrap()))
        .init();

    let config = Config::from_env();

    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(&config.database_url)
        .await
        .expect("Failed to connect to database");

    tracing::info!("Connected to database");

    // Run migrations
    sqlx::migrate!("../../migrations")
        .run(&pool)
        .await
        .expect("Failed to run migrations");

    tracing::info!("Migrations complete");

    let storage = Arc::new(LocalStorage::new(&config.storage_path));
    let rate_limiter = RateLimiter::new(1000, 60); // 1000 requests per 60 seconds per API key
    let geoip = Arc::new(GeoIpLookup::new(&config.geoip_db_path));

    // CORS
    let cors = CorsLayer::new()
        .allow_origin(tower_http::cors::Any)
        .allow_methods([Method::GET, Method::POST, Method::DELETE, Method::OPTIONS])
        .allow_headers([
            "content-type".parse().unwrap(),
            "authorization".parse().unwrap(),
            "x-api-key".parse().unwrap(),
            "content-encoding".parse().unwrap(),
        ]);

    let state = AppState {
        pool,
        config: config.clone(),
        storage,
        rate_limiter,
        geoip,
    };

    let app = routes::create_router()
        .with_state(state)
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
