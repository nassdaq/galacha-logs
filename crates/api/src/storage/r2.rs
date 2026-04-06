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
        // List existing chunks to find next index
        let prefix = format!("{}/", dir);
        let list = self.bucket
            .list(prefix.clone(), None)
            .await
            .map_err(|e| AppError::Internal(format!("R2 list failed: {}", e)))?;

        let mut max_idx: i64 = -1;
        for result in &list {
            for obj in &result.contents {
                if let Some(name) = obj.key.strip_prefix(&prefix) {
                    if let Some(idx_str) = name.strip_suffix(".json.gz") {
                        if let Ok(idx) = idx_str.parse::<i64>() {
                            max_idx = max_idx.max(idx);
                        }
                    }
                }
            }
        }
        let next_idx = (max_idx + 1) as usize;

        let chunk_key = format!("{}/{}.json.gz", dir, next_idx);
        self.store_segment(&chunk_key, data).await?;
        Ok(next_idx)
    }

    async fn read_all_chunks(&self, dir: &str) -> Result<Vec<Vec<u8>>, AppError> {
        let prefix = format!("{}/", dir);
        let list = self.bucket
            .list(prefix.clone(), None)
            .await
            .map_err(|e| AppError::Internal(format!("R2 list failed: {}", e)))?;

        let mut chunks: Vec<(usize, String)> = Vec::new();
        for result in &list {
            for obj in &result.contents {
                if let Some(name) = obj.key.strip_prefix(&prefix) {
                    if let Some(idx_str) = name.strip_suffix(".json.gz") {
                        if let Ok(idx) = idx_str.parse::<usize>() {
                            chunks.push((idx, obj.key.clone()));
                        }
                    }
                }
            }
        }

        if chunks.is_empty() {
            return Err(AppError::NotFound(format!("Session dir not found: {}", dir)));
        }

        chunks.sort_by_key(|(idx, _)| *idx);

        // Download all chunks in parallel for speed
        let futures: Vec<_> = chunks
            .iter()
            .map(|(idx, key)| {
                let bucket = self.bucket.clone();
                let key = key.clone();
                let idx = *idx;
                async move {
                    let resp = bucket.get_object(&key).await;
                    (idx, resp)
                }
            })
            .collect();

        let results = futures::future::join_all(futures).await;

        // Collect results in order
        let mut ordered: Vec<(usize, Vec<u8>)> = Vec::with_capacity(results.len());
        for (idx, resp) in results {
            let data = resp.map_err(|e| AppError::Internal(format!("R2 get failed: {}", e)))?;
            ordered.push((idx, data.to_vec()));
        }
        ordered.sort_by_key(|(idx, _)| *idx);

        Ok(ordered.into_iter().map(|(_, data)| data).collect())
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
