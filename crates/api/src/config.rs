use std::env;

#[derive(Clone)]
pub struct Config {
    pub database_url: String,
    pub jwt_secret: String,
    pub storage_path: String,
    pub geoip_db_path: String,
    pub port: u16,
    pub cors_origins: Vec<String>,
    pub github_client_id: String,
    pub github_client_secret: String,
    pub frontend_url: String,
    pub admin_user_id: String,
    pub snippe_api_key: String,
    pub snippe_webhook_secret: String,
}

impl Config {
    pub fn from_env() -> Self {
        Self {
            database_url: env::var("DATABASE_URL").expect("DATABASE_URL must be set"),
            jwt_secret: env::var("JWT_SECRET").expect("JWT_SECRET must be set"),
            storage_path: env::var("STORAGE_PATH").unwrap_or_else(|_| "./storage".to_string()),
            geoip_db_path: env::var("GEOIP_DB_PATH")
                .unwrap_or_else(|_| "./GeoLite2-City.mmdb".to_string()),
            port: env::var("PORT")
                .unwrap_or_else(|_| "3001".to_string())
                .parse()
                .expect("PORT must be a number"),
            cors_origins: env::var("CORS_ORIGINS")
                .unwrap_or_else(|_| "http://localhost:4321".to_string())
                .split(',')
                .map(|s| s.trim().to_string())
                .collect(),
            github_client_id: env::var("GITHUB_CLIENT_ID")
                .or_else(|_| env::var("CLIENT_ID"))
                .unwrap_or_default(),
            github_client_secret: env::var("GITHUB_CLIENT_SECRET")
                .or_else(|_| env::var("CLIENT_SECRET"))
                .unwrap_or_default(),
            frontend_url: env::var("FRONTEND_URL")
                .unwrap_or_else(|_| "http://localhost:4321".to_string()),
            admin_user_id: env::var("ADMIN_USER_ID").unwrap_or_default(),
            snippe_api_key: env::var("SNIPPE_API_KEY").unwrap_or_default(),
            snippe_webhook_secret: env::var("SNIPPE_WEBHOOK_SECRET").unwrap_or_default(),
        }
    }
}
