pub mod fs;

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
}
