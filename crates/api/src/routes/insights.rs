use axum::{
    extract::{Path, Query, State},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::models::project;
use crate::AppState;

// ═══════════════════════════════════════════════════════════════════════════════
// Core Web Vitals
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct WebVitals {
    pub avg_lcp: Option<f32>,
    pub avg_fid: Option<f32>,
    pub avg_cls: Option<f32>,
    pub avg_fcp: Option<f32>,
    pub avg_ttfb: Option<f32>,
    pub p75_lcp: Option<f32>,
    pub p75_fid: Option<f32>,
    pub p75_cls: Option<f32>,
    pub good_lcp_pct: Option<f64>,
    pub good_fid_pct: Option<f64>,
    pub good_cls_pct: Option<f64>,
}

#[derive(Deserialize)]
pub struct DaysQuery {
    #[serde(default = "default_days")]
    days: i32,
}

fn default_days() -> i32 { 7 }

async fn get_web_vitals(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<DaysQuery>,
) -> Result<Json<WebVitals>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.min(90).max(1);

    let vitals = sqlx::query_as::<_, WebVitals>(
        "SELECT
            AVG(lcp) as avg_lcp,
            AVG(fid) as avg_fid,
            AVG(cls) as avg_cls,
            AVG(fcp) as avg_fcp,
            AVG(ttfb) as avg_ttfb,
            PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY lcp)::real as p75_lcp,
            PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY fid)::real as p75_fid,
            PERCENTILE_CONT(0.75) WITHIN GROUP (ORDER BY cls)::real as p75_cls,
            100.0 * COUNT(*) FILTER (WHERE lcp < 2500) / NULLIF(COUNT(*), 0) as good_lcp_pct,
            100.0 * COUNT(*) FILTER (WHERE fid < 100) / NULLIF(COUNT(*), 0) as good_fid_pct,
            100.0 * COUNT(*) FILTER (WHERE cls < 0.1) / NULLIF(COUNT(*), 0) as good_cls_pct
         FROM performance_metrics
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int"
    )
    .bind(project_id)
    .bind(days)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(vitals))
}

// ═══════════════════════════════════════════════════════════════════════════════
// Scroll Depth Analytics
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Serialize)]
pub struct ScrollDepthResponse {
    pub depths: Vec<DepthStat>,
    pub by_page: Vec<PageScrollDepth>,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct DepthStat {
    pub depth: String,
    pub percentage: f64,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct PageScrollDepth {
    pub url: String,
    pub depth_25_pct: Option<f64>,
    pub depth_50_pct: Option<f64>,
    pub depth_75_pct: Option<f64>,
    pub depth_100_pct: Option<f64>,
    pub sessions: i64,
}

async fn get_scroll_depth(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<DaysQuery>,
) -> Result<Json<ScrollDepthResponse>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.min(90).max(1);

    // Overall depth distribution
    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(DISTINCT session_id) FROM scroll_depth
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int"
    )
    .bind(project_id)
    .bind(days)
    .fetch_one(&state.pool)
    .await
    .unwrap_or(0);

    let depths = if total > 0 {
        vec![
            DepthStat {
                depth: "25%".to_string(),
                percentage: sqlx::query_scalar::<_, i64>(
                    "SELECT COUNT(DISTINCT session_id) FROM scroll_depth
                     WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int AND depth_25 = true"
                ).bind(project_id).bind(days).fetch_one(&state.pool).await.unwrap_or(0) as f64 / total as f64 * 100.0,
            },
            DepthStat {
                depth: "50%".to_string(),
                percentage: sqlx::query_scalar::<_, i64>(
                    "SELECT COUNT(DISTINCT session_id) FROM scroll_depth
                     WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int AND depth_50 = true"
                ).bind(project_id).bind(days).fetch_one(&state.pool).await.unwrap_or(0) as f64 / total as f64 * 100.0,
            },
            DepthStat {
                depth: "75%".to_string(),
                percentage: sqlx::query_scalar::<_, i64>(
                    "SELECT COUNT(DISTINCT session_id) FROM scroll_depth
                     WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int AND depth_75 = true"
                ).bind(project_id).bind(days).fetch_one(&state.pool).await.unwrap_or(0) as f64 / total as f64 * 100.0,
            },
            DepthStat {
                depth: "100%".to_string(),
                percentage: sqlx::query_scalar::<_, i64>(
                    "SELECT COUNT(DISTINCT session_id) FROM scroll_depth
                     WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int AND depth_100 = true"
                ).bind(project_id).bind(days).fetch_one(&state.pool).await.unwrap_or(0) as f64 / total as f64 * 100.0,
            },
        ]
    } else {
        vec![]
    };

    // By page breakdown
    let by_page = sqlx::query_as::<_, PageScrollDepth>(
        "SELECT
            url,
            100.0 * COUNT(*) FILTER (WHERE depth_25) / NULLIF(COUNT(*), 0) as depth_25_pct,
            100.0 * COUNT(*) FILTER (WHERE depth_50) / NULLIF(COUNT(*), 0) as depth_50_pct,
            100.0 * COUNT(*) FILTER (WHERE depth_75) / NULLIF(COUNT(*), 0) as depth_75_pct,
            100.0 * COUNT(*) FILTER (WHERE depth_100) / NULLIF(COUNT(*), 0) as depth_100_pct,
            COUNT(*) as sessions
         FROM scroll_depth
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
         GROUP BY url
         ORDER BY sessions DESC
         LIMIT 10"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(ScrollDepthResponse { depths, by_page }))
}

// ═══════════════════════════════════════════════════════════════════════════════
// Click Heatmap Data
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct ClickPoint {
    pub x: i32,
    pub y: i32,
    pub count: i64,
}

#[derive(Deserialize)]
pub struct HeatmapQuery {
    #[serde(default = "default_days")]
    days: i32,
    url: Option<String>,
}

async fn get_heatmap(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<HeatmapQuery>,
) -> Result<Json<Vec<ClickPoint>>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.min(90).max(1);

    let clicks = if let Some(url) = params.url {
        sqlx::query_as::<_, ClickPoint>(
            "SELECT x, y, COUNT(*) as count
             FROM click_heatmap
             WHERE project_id = $1 AND timestamp > NOW() - INTERVAL '1 day' * $2::int AND url = $3
             GROUP BY x, y
             ORDER BY count DESC
             LIMIT 500"
        )
        .bind(project_id)
        .bind(days)
        .bind(url)
        .fetch_all(&state.pool)
        .await?
    } else {
        sqlx::query_as::<_, ClickPoint>(
            "SELECT x, y, COUNT(*) as count
             FROM click_heatmap
             WHERE project_id = $1 AND timestamp > NOW() - INTERVAL '1 day' * $2::int
             GROUP BY x, y
             ORDER BY count DESC
             LIMIT 500"
        )
        .bind(project_id)
        .bind(days)
        .fetch_all(&state.pool)
        .await?
    };

    Ok(Json(clicks))
}

// ═══════════════════════════════════════════════════════════════════════════════
// Rage Clicks (Frustration Detection)
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct RageClickSummary {
    pub target: Option<String>,
    pub count: i64,
    pub avg_clicks: f64,
}

async fn get_rage_clicks(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<DaysQuery>,
) -> Result<Json<Vec<RageClickSummary>>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.min(90).max(1);

    let rage = sqlx::query_as::<_, RageClickSummary>(
        "SELECT target, COUNT(*) as count, AVG(clicks)::float8 as avg_clicks
         FROM rage_clicks
         WHERE project_id = $1 AND timestamp > NOW() - INTERVAL '1 day' * $2::int
         GROUP BY target
         ORDER BY count DESC
         LIMIT 20"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(rage))
}

// ═══════════════════════════════════════════════════════════════════════════════
// Geo Distribution (World Map)
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct GeoPoint {
    pub country: Option<String>,
    pub country_code: Option<String>,
    pub city: Option<String>,
    pub count: i64,
    pub percentage: f64,
}

async fn get_geo_distribution(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<DaysQuery>,
) -> Result<Json<Vec<GeoPoint>>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.min(90).max(1);

    let geo = sqlx::query_as::<_, GeoPoint>(
        "WITH total AS (
            SELECT COUNT(*)::float8 as cnt FROM sessions
            WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
        )
        SELECT
            metadata->>'country' as country,
            metadata->>'countryCode' as country_code,
            metadata->>'city' as city,
            COUNT(*) as count,
            COALESCE(100.0 * COUNT(*) / NULLIF((SELECT cnt FROM total), 0), 0) as percentage
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
         GROUP BY metadata->>'country', metadata->>'countryCode', metadata->>'city'
         ORDER BY count DESC
         LIMIT 50"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(geo))
}

// ═══════════════════════════════════════════════════════════════════════════════
// User Journey / Funnel
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct JourneyStep {
    pub from_url: String,
    pub to_url: String,
    pub transitions: i64,
    pub drop_off_rate: f64,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct TopPage {
    pub url: Option<String>,
    pub views: i64,
    pub avg_time_on_page_ms: Option<i64>,
    pub bounce_rate: Option<f64>,
}

#[derive(Serialize)]
pub struct JourneyResponse {
    pub top_pages: Vec<TopPage>,
    pub top_entry_pages: Vec<TopPage>,
    pub top_exit_pages: Vec<TopPage>,
}

async fn get_journey(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<DaysQuery>,
) -> Result<Json<JourneyResponse>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.min(90).max(1);

    // Top pages by views (from session metadata URL and referrer tracking)
    let top_pages = sqlx::query_as::<_, TopPage>(
        "SELECT
            metadata->>'url' as url,
            COUNT(*) as views,
            AVG(EXTRACT(EPOCH FROM (COALESCE(end_time, start_time) - start_time)) * 1000)::bigint as avg_time_on_page_ms,
            100.0 * COUNT(*) FILTER (WHERE total_events < 3) / NULLIF(COUNT(*), 0) as bounce_rate
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int AND metadata->>'url' IS NOT NULL
         GROUP BY metadata->>'url'
         ORDER BY views DESC
         LIMIT 10"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    // Entry pages (sessions without internal referrer)
    let top_entry_pages = sqlx::query_as::<_, TopPage>(
        "SELECT
            metadata->>'url' as url,
            COUNT(*) as views,
            AVG(EXTRACT(EPOCH FROM (COALESCE(end_time, start_time) - start_time)) * 1000)::bigint as avg_time_on_page_ms,
            100.0 * COUNT(*) FILTER (WHERE total_events < 3) / NULLIF(COUNT(*), 0) as bounce_rate
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
           AND (metadata->>'referrer' IS NULL OR metadata->>'referrer' = '')
         GROUP BY metadata->>'url'
         ORDER BY views DESC
         LIMIT 10"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    // Exit pages (sessions with low events = likely exits)
    let top_exit_pages = sqlx::query_as::<_, TopPage>(
        "SELECT
            metadata->>'url' as url,
            COUNT(*) as views,
            AVG(EXTRACT(EPOCH FROM (COALESCE(end_time, start_time) - start_time)) * 1000)::bigint as avg_time_on_page_ms,
            100.0 * COUNT(*) FILTER (WHERE total_events < 5) / NULLIF(COUNT(*), 0) as bounce_rate
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
         GROUP BY metadata->>'url'
         ORDER BY bounce_rate DESC NULLS LAST
         LIMIT 10"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(&state.pool)
    .await
    .unwrap_or_default();

    Ok(Json(JourneyResponse {
        top_pages,
        top_entry_pages,
        top_exit_pages,
    }))
}

// ═══════════════════════════════════════════════════════════════════════════════
// Search Sessions by Identifier
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Deserialize)]
pub struct SearchQuery {
    pub q: String,
    #[serde(default = "default_limit")]
    pub limit: i32,
}

fn default_limit() -> i32 { 20 }

#[derive(Serialize, sqlx::FromRow)]
pub struct SearchResult {
    pub id: Uuid,
    pub visitor_id: String,
    pub user_identifier: Option<String>,
    pub start_time: chrono::DateTime<chrono::Utc>,
    pub total_events: i32,
    pub url: Option<String>,
}

async fn search_sessions(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<SearchQuery>,
) -> Result<Json<Vec<SearchResult>>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let limit = params.limit.min(100).max(1);
    let search = format!("%{}%", params.q);

    let results = sqlx::query_as::<_, SearchResult>(
        "SELECT
            id,
            visitor_id,
            user_identifier,
            start_time,
            total_events,
            metadata->>'url' as url
         FROM sessions
         WHERE project_id = $1 AND (
            user_identifier ILIKE $2
            OR visitor_id ILIKE $2
            OR metadata->>'url' ILIKE $2
         )
         ORDER BY start_time DESC
         LIMIT $3"
    )
    .bind(project_id)
    .bind(&search)
    .bind(limit)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(results))
}

// ═══════════════════════════════════════════════════════════════════════════════
// Router
// ═══════════════════════════════════════════════════════════════════════════════

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/projects/{project_id}/vitals", get(get_web_vitals))
        .route("/api/v1/projects/{project_id}/scroll-depth", get(get_scroll_depth))
        .route("/api/v1/projects/{project_id}/heatmap", get(get_heatmap))
        .route("/api/v1/projects/{project_id}/rage-clicks", get(get_rage_clicks))
        .route("/api/v1/projects/{project_id}/geo", get(get_geo_distribution))
        .route("/api/v1/projects/{project_id}/journey", get(get_journey))
        .route("/api/v1/projects/{project_id}/search", get(search_sessions))
}
