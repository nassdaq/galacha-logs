use axum::extract::FromRequestParts;
use axum::http::request::Parts;

use crate::error::AppError;
use crate::middleware::auth::FromRef;
use crate::models::project::Project;

pub struct ApiKeyProject {
    pub project: Project,
}

impl<S> FromRequestParts<S> for ApiKeyProject
where
    S: Send + Sync,
    crate::AppState: FromRef<S>,
{
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let app_state = crate::AppState::from_ref(state);

        let api_key = parts
            .headers
            .get("x-api-key")
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| AppError::Unauthorized("Missing X-API-Key header".to_string()))?;

        let project = crate::models::project::find_by_api_key(&app_state.pool, api_key).await?;

        Ok(ApiKeyProject { project })
    }
}
