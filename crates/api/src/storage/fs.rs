use std::path::PathBuf;
use tokio::fs;
use tokio::io::AsyncWriteExt;

use crate::error::AppError;
use super::StorageBackend;

#[derive(Clone)]
pub struct LocalStorage {
    base_path: PathBuf,
}

impl LocalStorage {
    pub fn new(base_path: &str) -> Self {
        Self {
            base_path: PathBuf::from(base_path),
        }
    }

    fn full_path(&self, path: &str) -> PathBuf {
        self.base_path.join(path)
    }
}

impl StorageBackend for LocalStorage {
    async fn store_segment(&self, path: &str, data: &[u8]) -> Result<usize, AppError> {
        let full_path = self.full_path(path);

        // Ensure parent directory exists
        if let Some(parent) = full_path.parent() {
            fs::create_dir_all(parent)
                .await
                .map_err(|e| AppError::Internal(format!("Failed to create directory: {}", e)))?;
        }

        let mut file = fs::File::create(&full_path)
            .await
            .map_err(|e| AppError::Internal(format!("Failed to create file: {}", e)))?;

        file.write_all(data)
            .await
            .map_err(|e| AppError::Internal(format!("Failed to write file: {}", e)))?;

        Ok(data.len())
    }

    async fn read_segment(&self, path: &str) -> Result<Vec<u8>, AppError> {
        let full_path = self.full_path(path);

        fs::read(&full_path)
            .await
            .map_err(|e| match e.kind() {
                std::io::ErrorKind::NotFound => {
                    AppError::NotFound(format!("Segment not found: {}", path))
                }
                _ => AppError::Internal(format!("Failed to read file: {}", e)),
            })
    }

    async fn delete_segment(&self, path: &str) -> Result<(), AppError> {
        let full_path = self.full_path(path);
        let _ = fs::remove_file(&full_path).await; // ignore if already gone
        Ok(())
    }

    async fn append_chunk(&self, dir: &str, data: &[u8]) -> Result<usize, AppError> {
        // Monotonic timestamp-based naming — no directory scan required on write.
        // Backward compat: `read_all_chunks` still recognizes legacy `N.json.gz` files.
        use std::time::{SystemTime, UNIX_EPOCH};
        let dir_path = self.full_path(dir);
        fs::create_dir_all(&dir_path)
            .await
            .map_err(|e| AppError::Internal(format!("Failed to create directory: {}", e)))?;

        let ts_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0);
        let rand = rand::random::<u32>();
        let chunk_path = dir_path.join(format!("chunk-{:013}-{:08x}.json.gz", ts_ms, rand));
        let mut file = fs::File::create(&chunk_path)
            .await
            .map_err(|e| AppError::Internal(format!("Failed to create chunk: {}", e)))?;
        file.write_all(data)
            .await
            .map_err(|e| AppError::Internal(format!("Failed to write chunk: {}", e)))?;

        Ok(ts_ms as usize)
    }

    async fn read_all_chunks(&self, dir: &str) -> Result<Vec<Vec<u8>>, AppError> {
        let dir_path = self.full_path(dir);

        let mut entries = match fs::read_dir(&dir_path).await {
            Ok(e) => e,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Err(AppError::NotFound(format!("Session dir not found: {}", dir)));
            }
            Err(e) => return Err(AppError::Internal(format!("Failed to read dir: {}", e))),
        };

        // Parse both new (`chunk-TS-RND.json.gz`) and legacy (`N.json.gz`) formats.
        let mut chunks: Vec<(u128, std::path::PathBuf)> = Vec::new();
        while let Some(entry) = entries.next_entry().await
            .map_err(|e| AppError::Internal(format!("Failed to read entry: {}", e)))? {
            if let Some(name) = entry.file_name().to_str() {
                if let Some(rest) = name.strip_suffix(".json.gz") {
                    if let Some(ts_suffix) = rest.strip_prefix("chunk-") {
                        if let Some((ts_str, _)) = ts_suffix.split_once('-') {
                            if let Ok(ts) = ts_str.parse::<u128>() {
                                chunks.push((ts, entry.path()));
                                continue;
                            }
                        }
                    }
                    // Legacy N.json.gz
                    if let Ok(idx) = rest.parse::<u128>() {
                        chunks.push((idx, entry.path()));
                    }
                }
            }
        }
        chunks.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));

        let mut result = Vec::with_capacity(chunks.len());
        for (_, path) in chunks {
            let data = fs::read(&path)
                .await
                .map_err(|e| AppError::Internal(format!("Failed to read chunk: {}", e)))?;
            result.push(data);
        }

        Ok(result)
    }

    async fn delete_dir(&self, dir: &str) -> Result<(), AppError> {
        let dir_path = self.full_path(dir);
        let _ = fs::remove_dir_all(&dir_path).await;
        Ok(())
    }
}
