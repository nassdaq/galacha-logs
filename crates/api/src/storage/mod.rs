pub mod fs;
pub mod s3;

use std::sync::Arc;
use tokio::sync::RwLock;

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

    fn append_chunk(
        &self,
        dir: &str,
        data: &[u8],
    ) -> impl std::future::Future<Output = Result<usize, AppError>> + Send;

    fn read_all_chunks(
        &self,
        dir: &str,
    ) -> impl std::future::Future<Output = Result<Vec<Vec<u8>>, AppError>> + Send;

    fn delete_dir(
        &self,
        dir: &str,
    ) -> impl std::future::Future<Output = Result<(), AppError>> + Send;
}

/// Unified storage over Local FS or any S3-compatible backend (R2, MinIO, AWS S3).
#[derive(Clone)]
pub enum Storage {
    Local(fs::LocalStorage),
    S3(s3::S3Storage),
}

impl Storage {
    pub fn local(path: &str) -> Self {
        Storage::Local(fs::LocalStorage::new(path))
    }

    pub async fn r2(
        account_id: &str,
        access_key: &str,
        secret_key: &str,
        bucket: &str,
    ) -> Result<Self, AppError> {
        Ok(Storage::S3(s3::S3Storage::r2(account_id, access_key, secret_key, bucket).await?))
    }

    pub async fn s3(
        endpoint: &str,
        region: &str,
        access_key: &str,
        secret_key: &str,
        bucket: &str,
    ) -> Result<Self, AppError> {
        Ok(Storage::S3(
            s3::S3Storage::new(endpoint, region, access_key, secret_key, bucket).await?,
        ))
    }
}

impl StorageBackend for Storage {
    async fn store_segment(&self, path: &str, data: &[u8]) -> Result<usize, AppError> {
        match self {
            Storage::Local(s) => s.store_segment(path, data).await,
            Storage::S3(s) => s.store_segment(path, data).await,
        }
    }

    async fn read_segment(&self, path: &str) -> Result<Vec<u8>, AppError> {
        match self {
            Storage::Local(s) => s.read_segment(path).await,
            Storage::S3(s) => s.read_segment(path).await,
        }
    }

    async fn delete_segment(&self, path: &str) -> Result<(), AppError> {
        match self {
            Storage::Local(s) => s.delete_segment(path).await,
            Storage::S3(s) => s.delete_segment(path).await,
        }
    }

    async fn append_chunk(&self, dir: &str, data: &[u8]) -> Result<usize, AppError> {
        match self {
            Storage::Local(s) => s.append_chunk(dir, data).await,
            Storage::S3(s) => s.append_chunk(dir, data).await,
        }
    }

    async fn read_all_chunks(&self, dir: &str) -> Result<Vec<Vec<u8>>, AppError> {
        match self {
            Storage::Local(s) => s.read_all_chunks(dir).await,
            Storage::S3(s) => s.read_all_chunks(dir).await,
        }
    }

    async fn delete_dir(&self, dir: &str) -> Result<(), AppError> {
        match self {
            Storage::Local(s) => s.delete_dir(dir).await,
            Storage::S3(s) => s.delete_dir(dir).await,
        }
    }
}

/// Runtime-swappable storage router.
///
/// Writes go to the active backend. Reads try the active backend first, then
/// fall back to other configured backends (so sessions written to R2 remain
/// readable after admin flips to MinIO, and vice-versa).
///
/// Callers that know the session's `storage_backend` stamp can route directly
/// via [`StorageRouter::for_backend`].
#[derive(Clone)]
pub struct StorageRouter {
    inner: Arc<RwLock<RouterInner>>,
}

struct RouterInner {
    r2: Option<Arc<Storage>>,
    minio: Option<Arc<Storage>>,
    local: Option<Arc<Storage>>,
    active: String,
}

impl StorageRouter {
    pub fn new(
        r2: Option<Storage>,
        minio: Option<Storage>,
        local: Option<Storage>,
        active: String,
    ) -> Self {
        Self {
            inner: Arc::new(RwLock::new(RouterInner {
                r2: r2.map(Arc::new),
                minio: minio.map(Arc::new),
                local: local.map(Arc::new),
                active,
            })),
        }
    }

    /// Replace MinIO client (e.g. after admin updates creds in the DB).
    pub async fn set_minio(&self, minio: Option<Storage>) {
        let mut inner = self.inner.write().await;
        inner.minio = minio.map(Arc::new);
    }

    /// Switch active backend for new writes.
    pub async fn set_active(&self, active: String) {
        let mut inner = self.inner.write().await;
        inner.active = active;
    }

    pub async fn active_name(&self) -> String {
        self.inner.read().await.active.clone()
    }

    /// Active backend handle — for write paths.
    pub async fn active(&self) -> Arc<Storage> {
        let inner = self.inner.read().await;
        pick(&inner, &inner.active).unwrap_or_else(|| {
            // Fallback: any configured backend, preferring local. Keeps the
            // process alive if admin typo'd the active name.
            inner.local.clone()
                .or_else(|| inner.r2.clone())
                .or_else(|| inner.minio.clone())
                .expect("no storage backends configured")
        })
    }

    /// Explicit lookup — for read paths that have a session's storage stamp.
    pub async fn for_backend(&self, name: &str) -> Arc<Storage> {
        let inner = self.inner.read().await;
        pick(&inner, name).unwrap_or_else(|| {
            pick(&inner, &inner.active).expect("active backend missing")
        })
    }

    /// Snapshot of which backends are configured (for admin UI).
    pub async fn configured(&self) -> Vec<String> {
        let inner = self.inner.read().await;
        let mut out = Vec::new();
        if inner.r2.is_some()    { out.push("r2".to_string()); }
        if inner.minio.is_some() { out.push("minio".to_string()); }
        if inner.local.is_some() { out.push("local".to_string()); }
        out
    }
}

fn pick(inner: &RouterInner, name: &str) -> Option<Arc<Storage>> {
    match name {
        "r2" => inner.r2.clone(),
        "minio" => inner.minio.clone(),
        "local" => inner.local.clone(),
        _ => None,
    }
}

// Blanket StorageBackend impl on the router: writes → active, reads → active
// then fall back to every other configured backend on ANY error (not just
// NotFound). This is critical: a broken active backend (bad creds, XML parse
// bug, network blip) must not strand reads on the healthy one.
//
// Callers that know the session's stamped backend should prefer
// [`StorageRouter::for_backend`] for a direct route.
impl StorageBackend for StorageRouter {
    async fn store_segment(&self, path: &str, data: &[u8]) -> Result<usize, AppError> {
        self.active().await.store_segment(path, data).await
    }

    async fn read_segment(&self, path: &str) -> Result<Vec<u8>, AppError> {
        let mut last_err: Option<AppError> = None;
        let active = self.active().await;
        match active.read_segment(path).await {
            Ok(v) => return Ok(v),
            Err(e) => last_err = Some(e),
        }
        for other in self.fallbacks().await {
            match other.read_segment(path).await {
                Ok(v) => return Ok(v),
                Err(e) => last_err = Some(e),
            }
        }
        Err(last_err.unwrap_or_else(|| AppError::NotFound(format!("Segment not found: {}", path))))
    }

    async fn delete_segment(&self, path: &str) -> Result<(), AppError> {
        // Delete from all — idempotent; removes lingering copies on any backend.
        let _ = self.active().await.delete_segment(path).await;
        for other in self.fallbacks().await {
            let _ = other.delete_segment(path).await;
        }
        Ok(())
    }

    async fn append_chunk(&self, dir: &str, data: &[u8]) -> Result<usize, AppError> {
        self.active().await.append_chunk(dir, data).await
    }

    async fn read_all_chunks(&self, dir: &str) -> Result<Vec<Vec<u8>>, AppError> {
        let mut last_err: Option<AppError> = None;
        let active = self.active().await;
        match active.read_all_chunks(dir).await {
            Ok(v) if !v.is_empty() => return Ok(v),
            Ok(_) => {} // empty — keep looking on other backends
            Err(e) => last_err = Some(e),
        }
        for other in self.fallbacks().await {
            match other.read_all_chunks(dir).await {
                Ok(v) if !v.is_empty() => return Ok(v),
                Ok(_) => {}
                Err(e) => last_err = Some(e),
            }
        }
        Err(last_err.unwrap_or_else(|| AppError::NotFound(format!("Session dir not found: {}", dir))))
    }

    async fn delete_dir(&self, dir: &str) -> Result<(), AppError> {
        let _ = self.active().await.delete_dir(dir).await;
        for other in self.fallbacks().await {
            let _ = other.delete_dir(dir).await;
        }
        Ok(())
    }
}

impl StorageRouter {
    async fn fallbacks(&self) -> Vec<Arc<Storage>> {
        let inner = self.inner.read().await;
        let mut out: Vec<Arc<Storage>> = Vec::new();
        for (name, slot) in [
            ("r2", &inner.r2),
            ("minio", &inner.minio),
            ("local", &inner.local),
        ] {
            if name != inner.active {
                if let Some(s) = slot {
                    out.push(s.clone());
                }
            }
        }
        out
    }
}
