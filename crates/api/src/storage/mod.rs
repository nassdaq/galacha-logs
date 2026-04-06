pub mod fs;
pub mod r2;

use crate::error::AppError;

pub trait StorageBackend: Send + Sync {
    fn store_segment(
        &self,
        path: &str,
        data: &[u8],
    ) -> impl std::future::Future<Output = Result<usize, AppError>> + Send;

    fn read_segment(
        &self,
        path: &str,
    ) -> impl std::future::Future<Output = Result<Vec<u8>, AppError>> + Send;

    fn delete_segment(
        &self,
        path: &str,
    ) -> impl std::future::Future<Output = Result<(), AppError>> + Send;

    /// Append a chunk file to a session directory and return the chunk index.
    fn append_chunk(
        &self,
        dir: &str,
        data: &[u8],
    ) -> impl std::future::Future<Output = Result<usize, AppError>> + Send;

    /// Read all chunk files from a session directory, merged into one buffer.
    fn read_all_chunks(
        &self,
        dir: &str,
    ) -> impl std::future::Future<Output = Result<Vec<Vec<u8>>, AppError>> + Send;

    /// Delete an entire session directory.
    fn delete_dir(
        &self,
        dir: &str,
    ) -> impl std::future::Future<Output = Result<(), AppError>> + Send;
}

/// Unified storage that can be either local filesystem or Cloudflare R2.
#[derive(Clone)]
pub enum Storage {
    Local(fs::LocalStorage),
    R2(r2::R2Storage),
}

impl Storage {
    pub fn local(path: &str) -> Self {
        Storage::Local(fs::LocalStorage::new(path))
    }

    pub async fn r2(account_id: &str, access_key: &str, secret_key: &str, bucket: &str) -> Result<Self, AppError> {
        Ok(Storage::R2(r2::R2Storage::new(account_id, access_key, secret_key, bucket).await?))
    }
}

impl StorageBackend for Storage {
    async fn store_segment(&self, path: &str, data: &[u8]) -> Result<usize, AppError> {
        match self {
            Storage::Local(s) => s.store_segment(path, data).await,
            Storage::R2(s) => s.store_segment(path, data).await,
        }
    }

    async fn read_segment(&self, path: &str) -> Result<Vec<u8>, AppError> {
        match self {
            Storage::Local(s) => s.read_segment(path).await,
            Storage::R2(s) => s.read_segment(path).await,
        }
    }

    async fn delete_segment(&self, path: &str) -> Result<(), AppError> {
        match self {
            Storage::Local(s) => s.delete_segment(path).await,
            Storage::R2(s) => s.delete_segment(path).await,
        }
    }

    async fn append_chunk(&self, dir: &str, data: &[u8]) -> Result<usize, AppError> {
        match self {
            Storage::Local(s) => s.append_chunk(dir, data).await,
            Storage::R2(s) => s.append_chunk(dir, data).await,
        }
    }

    async fn read_all_chunks(&self, dir: &str) -> Result<Vec<Vec<u8>>, AppError> {
        match self {
            Storage::Local(s) => s.read_all_chunks(dir).await,
            Storage::R2(s) => s.read_all_chunks(dir).await,
        }
    }

    async fn delete_dir(&self, dir: &str) -> Result<(), AppError> {
        match self {
            Storage::Local(s) => s.delete_dir(dir).await,
            Storage::R2(s) => s.delete_dir(dir).await,
        }
    }
}
