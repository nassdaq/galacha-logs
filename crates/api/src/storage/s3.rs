use s3::{Bucket, Region};
use s3::creds::Credentials;
use crate::error::AppError;
use super::StorageBackend;

/// Generic S3-compatible storage. Works with Cloudflare R2, MinIO, AWS S3,
/// and any other provider that speaks the S3 wire protocol.
#[derive(Clone)]
pub struct S3Storage {
    bucket: Box<Bucket>,
}

impl S3Storage {
    pub async fn new(
        endpoint: &str,
        region_name: &str,
        access_key_id: &str,
        secret_access_key: &str,
        bucket_name: &str,
    ) -> Result<Self, AppError> {
        let region = Region::Custom {
            region: region_name.to_string(),
            endpoint: endpoint.to_string(),
        };

        let creds = Credentials::new(
            Some(access_key_id),
            Some(secret_access_key),
            None,
            None,
            None,
        ).map_err(|e| AppError::Internal(format!("S3 credentials error: {}", e)))?;

        let bucket = Bucket::new(bucket_name, region, creds)
            .map_err(|e| AppError::Internal(format!("S3 bucket error: {}", e)))?
            .with_path_style();

        Ok(Self { bucket })
    }

    /// Cloudflare R2 uses account-scoped endpoints.
    pub async fn r2(
        account_id: &str,
        access_key_id: &str,
        secret_access_key: &str,
        bucket_name: &str,
    ) -> Result<Self, AppError> {
        let endpoint = format!("https://{}.r2.cloudflarestorage.com", account_id);
        Self::new(&endpoint, "auto", access_key_id, secret_access_key, bucket_name).await
    }
}

impl StorageBackend for S3Storage {
    async fn store_segment(&self, path: &str, data: &[u8]) -> Result<usize, AppError> {
        let len = data.len();
        self.bucket
            .put_object_with_content_type(path, data, "application/gzip")
            .await
            .map_err(|e| AppError::Internal(format!("S3 put failed: {}", e)))?;
        Ok(len)
    }

    async fn read_segment(&self, path: &str) -> Result<Vec<u8>, AppError> {
        let resp = self.bucket
            .get_object(path)
            .await
            .map_err(|e| {
                let msg = e.to_string();
                if msg.contains("NoSuchKey") || msg.contains("404") || msg.contains("not found") {
                    AppError::NotFound(format!("Segment not found: {}", path))
                } else {
                    AppError::Internal(format!("S3 get failed: {}", e))
                }
            })?;

        Ok(resp.to_vec())
    }

    async fn delete_segment(&self, path: &str) -> Result<(), AppError> {
        let _ = self.bucket.delete_object(path).await;
        Ok(())
    }

    async fn append_chunk(&self, dir: &str, data: &[u8]) -> Result<usize, AppError> {
        // Monotonic timestamp + random suffix — no LIST required, chronologically sortable.
        use std::time::{SystemTime, UNIX_EPOCH};
        let ts_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let rand = rand::random::<u32>();
        let chunk_key = format!("{}/chunk-{:013}-{:08x}.json.gz", dir, ts_ms, rand);
        self.store_segment(&chunk_key, data).await?;
        Ok(ts_ms as usize)
    }

    async fn read_all_chunks(&self, dir: &str) -> Result<Vec<Vec<u8>>, AppError> {
        use futures::stream::{self, StreamExt};

        const MAX_CONCURRENT_DOWNLOADS: usize = 4;

        let prefix = format!("{}/", dir);
        let list = self.bucket
            .list(prefix.clone(), None)
            .await
            .map_err(|e| AppError::Internal(format!("S3 list failed: {}", e)))?;

        let mut chunks: Vec<(u128, String)> = Vec::new();
        for result in &list {
            for obj in &result.contents {
                if let Some(name) = obj.key.strip_prefix(&prefix) {
                    if let Some(rest) = name.strip_suffix(".json.gz") {
                        if rest.contains('/') { continue; }

                        if let Some(ts_suffix) = rest.strip_prefix("chunk-") {
                            if let Some((ts_str, _)) = ts_suffix.split_once('-') {
                                if let Ok(ts) = ts_str.parse::<u128>() {
                                    chunks.push((ts, obj.key.clone()));
                                    continue;
                                }
                            }
                        }
                        if let Ok(idx) = rest.parse::<u128>() {
                            chunks.push((idx, obj.key.clone()));
                        }
                    }
                }
            }
        }

        if chunks.is_empty() {
            return Err(AppError::NotFound(format!("Session dir not found: {}", dir)));
        }

        chunks.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)));

        let keys: Vec<String> = chunks.into_iter().map(|(_, k)| k).collect();
        let total = keys.len();
        let mut ordered: Vec<Vec<u8>> = Vec::with_capacity(total);

        let mut stream = stream::iter(keys.into_iter().map(|key| {
            let bucket = self.bucket.clone();
            async move { bucket.get_object(&key).await }
        }))
        .buffered(MAX_CONCURRENT_DOWNLOADS);

        while let Some(resp) = stream.next().await {
            let data = resp.map_err(|e| AppError::Internal(format!("S3 get failed: {}", e)))?;
            ordered.push(data.to_vec());
        }

        Ok(ordered)
    }

    async fn delete_dir(&self, dir: &str) -> Result<(), AppError> {
        let prefix = format!("{}/", dir);
        let list = self.bucket
            .list(prefix, None)
            .await
            .map_err(|e| AppError::Internal(format!("S3 list for delete failed: {}", e)))?;

        for result in &list {
            for obj in &result.contents {
                let _ = self.bucket.delete_object(&obj.key).await;
            }
        }

        Ok(())
    }
}
