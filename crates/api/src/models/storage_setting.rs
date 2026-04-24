use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
pub struct StorageSettings {
    pub id: i32,
    pub active_backend: String,
    pub minio_endpoint: Option<String>,
    pub minio_region: String,
    pub minio_access_key: Option<String>,
    pub minio_secret_key: Option<String>,
    pub minio_bucket: Option<String>,
    pub updated_at: DateTime<Utc>,
    pub updated_by: Option<Uuid>,
}

impl StorageSettings {
    pub fn minio_configured(&self) -> bool {
        self.minio_endpoint.as_deref().map(|s| !s.is_empty()).unwrap_or(false)
            && self.minio_access_key.as_deref().map(|s| !s.is_empty()).unwrap_or(false)
            && self.minio_secret_key.as_deref().map(|s| !s.is_empty()).unwrap_or(false)
            && self.minio_bucket.as_deref().map(|s| !s.is_empty()).unwrap_or(false)
    }
}

pub async fn load(pool: &PgPool) -> Result<StorageSettings, AppError> {
    sqlx::query_as::<_, StorageSettings>(
        "SELECT * FROM storage_settings WHERE id = 1"
    )
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::Internal("storage_settings row missing".to_string()))
}

#[derive(Debug, Deserialize)]
pub struct UpdateStorageSettings {
    pub active_backend: Option<String>,
    pub minio_endpoint: Option<String>,
    pub minio_region: Option<String>,
    pub minio_access_key: Option<String>,
    pub minio_secret_key: Option<String>,
    pub minio_bucket: Option<String>,
}

pub async fn update(
    pool: &PgPool,
    updated_by: Uuid,
    patch: UpdateStorageSettings,
) -> Result<StorageSettings, AppError> {
    if let Some(ref b) = patch.active_backend {
        if !["r2", "minio", "local"].contains(&b.as_str()) {
            return Err(AppError::BadRequest(format!(
                "active_backend must be one of r2|minio|local, got {}",
                b
            )));
        }
    }

    let row = sqlx::query_as::<_, StorageSettings>(
        r#"
        UPDATE storage_settings SET
            active_backend   = COALESCE($1, active_backend),
            minio_endpoint   = COALESCE($2, minio_endpoint),
            minio_region     = COALESCE($3, minio_region),
            minio_access_key = COALESCE($4, minio_access_key),
            minio_secret_key = COALESCE($5, minio_secret_key),
            minio_bucket     = COALESCE($6, minio_bucket),
            updated_at       = NOW(),
            updated_by       = $7
        WHERE id = 1
        RETURNING *
        "#,
    )
    .bind(patch.active_backend)
    .bind(patch.minio_endpoint)
    .bind(patch.minio_region)
    .bind(patch.minio_access_key)
    .bind(patch.minio_secret_key)
    .bind(patch.minio_bucket)
    .bind(updated_by)
    .fetch_one(pool)
    .await?;

    Ok(row)
}
