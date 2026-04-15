use s3::{Bucket, Region};
use s3::creds::Credentials;
use crate::error::AppError;
use super::StorageBackend;

#[derive(Clone)]
pub struct R2Storage {
    bucket: Box<Bucket>,
}

impl R2Storage {
    pub async fn new(
        account_id: &str,
        access_key_id: &str,
        secret_access_key: &str,
        bucket_name: &str,
    ) -> Result<Self, AppError> {
        let endpoint = format!("https://{}.r2.cloudflarestorage.com", account_id);

        let region = Region::Custom {
            region: "auto".to_string(),
            endpoint,
        };

        let creds = Credentials::new(
            Some(access_key_id),
            Some(secret_access_key),
            None,
            None,
            None,
        ).map_err(|e| AppError::Internal(format!("R2 credentials error: {}", e)))?;

        let bucket = Bucket::new(bucket_name, region, creds)
            .map_err(|e| AppError::Internal(format!("R2 bucket error: {}", e)))?
            .with_path_style();

        Ok(Self { bucket })
    }
}

impl StorageBackend for R2Storage {
    async fn store_segment(&self, path: &str, data: &[u8]) -> Result<usize, AppError> {
        let len = data.len();
        self.bucket
            .put_object_with_content_type(path, data, "application/gzip")
            .await
            .map_err(|e| AppError::Internal(format!("R2 put failed: {}", e)))?;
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
                    AppError::Internal(format!("R2 get failed: {}", e))
                }
            })?;

        Ok(resp.to_vec())
    }

    async fn delete_segment(&self, path: &str) -> Result<(), AppError> {
        let _ = self.bucket.delete_object(path).await;
        Ok(())
    }

    async fn append_chunk(&self, dir: &str, data: &[u8]) -> Result<usize, AppError> {
        // Use monotonic timestamp-based naming — skips the LIST operation entirely.
        // Format: `chunk-{timestamp_ms:013}-{random:08x}.json.gz`
        //   - 13-digit timestamp ensures chronological sort until year 2286
        //   - 8-hex random suffix prevents collisions on same-ms bursts
        // Backward compat: `read_all_chunks` still recognizes legacy `N.json.gz` files.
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

        // Bound concurrency so a huge session doesn't buffer hundreds of chunks
        // in memory at once. 4 is a balance: still fast enough for the dashboard,
        // but keeps peak RSS per call around 4×chunk_size instead of N×chunk_size.
        const MAX_CONCURRENT_DOWNLOADS: usize = 4;

        let prefix = format!("{}/", dir);
        let list = self.bucket
            .list(prefix.clone(), None)
            .await
            .map_err(|e| AppError::Internal(format!("R2 list failed: {}", e)))?;

        // Parse both new (`chunk-TS-RND.json.gz`) and legacy (`N.json.gz`) formats.
        // Sort key is (ts_ms_or_idx, full_key) so ties break deterministically.
        let mut chunks: Vec<(u128, String)> = Vec::new();
        for result in &list {
            for obj in &result.contents {
                if let Some(name) = obj.key.strip_prefix(&prefix) {
                    if let Some(rest) = name.strip_suffix(".json.gz") {
                        // Skip non-chunk files (e.g. frames/, replay.mp4)
                        if rest.contains('/') { continue; }

                        if let Some(ts_suffix) = rest.strip_prefix("chunk-") {
                            // New format: chunk-{ts_ms}-{random}
                            if let Some((ts_str, _)) = ts_suffix.split_once('-') {
                                if let Ok(ts) = ts_str.parse::<u128>() {
                                    chunks.push((ts, obj.key.clone()));
                                    continue;
                                }
                            }
                        }
                        // Legacy format: N.json.gz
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

        // Use a bounded stream to cap in-flight HTTP + response buffers.
        // Order is preserved via `buffered` (ordered). `buffer_unordered`
        // would be faster but we want deterministic chunk order for replay.
        let keys: Vec<String> = chunks.into_iter().map(|(_, k)| k).collect();
        let total = keys.len();
        let mut ordered: Vec<Vec<u8>> = Vec::with_capacity(total);

        let mut stream = stream::iter(keys.into_iter().map(|key| {
            let bucket = self.bucket.clone();
            async move { bucket.get_object(&key).await }
        }))
        .buffered(MAX_CONCURRENT_DOWNLOADS);

        while let Some(resp) = stream.next().await {
            let data = resp.map_err(|e| AppError::Internal(format!("R2 get failed: {}", e)))?;
            ordered.push(data.to_vec());
        }

        Ok(ordered)
    }

    async fn delete_dir(&self, dir: &str) -> Result<(), AppError> {
        let prefix = format!("{}/", dir);
        let list = self.bucket
            .list(prefix, None)
            .await
            .map_err(|e| AppError::Internal(format!("R2 list for delete failed: {}", e)))?;

        for result in &list {
            for obj in &result.contents {
                let _ = self.bucket.delete_object(&obj.key).await;
            }
        }

        Ok(())
    }
}
