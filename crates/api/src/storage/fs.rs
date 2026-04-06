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
        let dir_path = self.full_path(dir);
        fs::create_dir_all(&dir_path)
            .await
            .map_err(|e| AppError::Internal(format!("Failed to create directory: {}", e)))?;

        // Find next chunk index by counting existing .gz files
        let mut entries = fs::read_dir(&dir_path)
            .await
            .map_err(|e| AppError::Internal(format!("Failed to read dir: {}", e)))?;

        let mut max_idx: i64 = -1;
        while let Some(entry) = entries.next_entry().await
            .map_err(|e| AppError::Internal(format!("Failed to read entry: {}", e)))? {
            if let Some(name) = entry.file_name().to_str() {
                if let Some(idx_str) = name.strip_suffix(".json.gz") {
                    if let Ok(idx) = idx_str.parse::<i64>() {
                        max_idx = max_idx.max(idx);
                    }
                }
            }
        }
        let next_idx = (max_idx + 1) as usize;

        let chunk_path = dir_path.join(format!("{}.json.gz", next_idx));
        let mut file = fs::File::create(&chunk_path)
            .await
            .map_err(|e| AppError::Internal(format!("Failed to create chunk: {}", e)))?;
        file.write_all(data)
            .await
            .map_err(|e| AppError::Internal(format!("Failed to write chunk: {}", e)))?;

        Ok(next_idx)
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

        // Collect chunk filenames and sort by index
        let mut chunks: Vec<(usize, std::path::PathBuf)> = Vec::new();
        while let Some(entry) = entries.next_entry().await
            .map_err(|e| AppError::Internal(format!("Failed to read entry: {}", e)))? {
            if let Some(name) = entry.file_name().to_str() {
                if let Some(idx_str) = name.strip_suffix(".json.gz") {
                    if let Ok(idx) = idx_str.parse::<usize>() {
                        chunks.push((idx, entry.path()));
                    }
                }
            }
        }
        chunks.sort_by_key(|(idx, _)| *idx);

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
