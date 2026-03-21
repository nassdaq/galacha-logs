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
}
