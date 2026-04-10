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
// Query Params
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Deserialize)]
pub struct DaysQuery {
    #[serde(default = "default_days")]
    days: i32,
}

fn default_days() -> i32 { 7 }

// ═══════════════════════════════════════════════════════════════════════════════
// Session Stats Overview
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow, Default)]
pub struct SessionStats {
    pub total_sessions: i64,
    pub total_events: i64,
    pub avg_duration_ms: Option<i64>,
    pub avg_events_per_session: Option<f64>,
    pub unique_visitors: i64,
    pub identified_users: i64,
}

async fn get_session_stats(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<DaysQuery>,
) -> Result<Json<SessionStats>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.min(90).max(1);

    let stats = sqlx::query_as::<_, SessionStats>(
        "SELECT
            COUNT(*) as total_sessions,
            COALESCE(SUM(total_events), 0) as total_events,
            AVG(EXTRACT(EPOCH FROM (COALESCE(end_time, NOW()) - start_time)) * 1000)::bigint as avg_duration_ms,
            AVG(total_events)::float8 as avg_events_per_session,
            COUNT(DISTINCT visitor_id) as unique_visitors,
            COUNT(DISTINCT user_identifier) FILTER (WHERE user_identifier IS NOT NULL) as identified_users
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int"
    )
    .bind(project_id)
    .bind(days)
    .fetch_optional(&state.pool)
    .await?
    .unwrap_or_default();

    Ok(Json(stats))
}

// ═══════════════════════════════════════════════════════════════════════════════
// Device & Browser Breakdown (from userAgent)
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct DeviceStat {
    pub device_type: Option<String>,
    pub count: i64,
    pub percentage: f64,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct BrowserStat {
    pub browser: Option<String>,
    pub count: i64,
    pub percentage: f64,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct OsStat {
    pub os: Option<String>,
    pub count: i64,
    pub percentage: f64,
}

#[derive(Serialize)]
pub struct DeviceBreakdown {
    pub devices: Vec<DeviceStat>,
    pub browsers: Vec<BrowserStat>,
    pub operating_systems: Vec<OsStat>,
}

async fn get_device_breakdown(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<DaysQuery>,
) -> Result<Json<DeviceBreakdown>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.min(90).max(1);

    // Run 3 queries in parallel instead of sequential (was 3 round-trips, now 1).
    let pool = &state.pool;

    let devices_fut = sqlx::query_as::<_, DeviceStat>(
        "WITH total AS (
            SELECT COUNT(*)::float8 as cnt FROM sessions
            WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
        )
        SELECT
            CASE
                WHEN metadata->>'userAgent' ILIKE '%mobile%' OR metadata->>'userAgent' ILIKE '%android%' THEN 'Mobile'
                WHEN metadata->>'userAgent' ILIKE '%tablet%' OR metadata->>'userAgent' ILIKE '%ipad%' THEN 'Tablet'
                ELSE 'Desktop'
            END as device_type,
            COUNT(*) as count,
            COALESCE(100.0 * COUNT(*) / NULLIF((SELECT cnt FROM total), 0), 0) as percentage
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
         GROUP BY device_type
         ORDER BY count DESC"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool);

    let browsers_fut = sqlx::query_as::<_, BrowserStat>(
        "WITH total AS (
            SELECT COUNT(*)::float8 as cnt FROM sessions
            WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
        )
        SELECT
            CASE
                WHEN metadata->>'userAgent' ILIKE '%firefox%' THEN 'Firefox'
                WHEN metadata->>'userAgent' ILIKE '%edg%' THEN 'Edge'
                WHEN metadata->>'userAgent' ILIKE '%chrome%' THEN 'Chrome'
                WHEN metadata->>'userAgent' ILIKE '%safari%' THEN 'Safari'
                WHEN metadata->>'userAgent' ILIKE '%opera%' THEN 'Opera'
                ELSE 'Other'
            END as browser,
            COUNT(*) as count,
            COALESCE(100.0 * COUNT(*) / NULLIF((SELECT cnt FROM total), 0), 0) as percentage
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
         GROUP BY browser
         ORDER BY count DESC
         LIMIT 10"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool);

    let os_fut = sqlx::query_as::<_, OsStat>(
        "WITH total AS (
            SELECT COUNT(*)::float8 as cnt FROM sessions
            WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
        )
        SELECT
            CASE
                WHEN metadata->>'userAgent' ILIKE '%windows%' THEN 'Windows'
                WHEN metadata->>'userAgent' ILIKE '%mac os%' OR metadata->>'userAgent' ILIKE '%macintosh%' THEN 'macOS'
                WHEN metadata->>'userAgent' ILIKE '%iphone%' OR metadata->>'userAgent' ILIKE '%ipad%' THEN 'iOS'
                WHEN metadata->>'userAgent' ILIKE '%android%' THEN 'Android'
                WHEN metadata->>'userAgent' ILIKE '%linux%' THEN 'Linux'
                ELSE 'Other'
            END as os,
            COUNT(*) as count,
            COALESCE(100.0 * COUNT(*) / NULLIF((SELECT cnt FROM total), 0), 0) as percentage
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
         GROUP BY os
         ORDER BY count DESC"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool);

    let (devices, browsers, operating_systems) = tokio::try_join!(devices_fut, browsers_fut, os_fut)?;

    Ok(Json(DeviceBreakdown { devices, browsers, operating_systems }))
}

// ═══════════════════════════════════════════════════════════════════════════════
// Time-based Access Patterns
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct HourStat {
    pub hour: i32,
    pub count: i64,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct DayStat {
    pub day: String,
    pub count: i64,
}

#[derive(Serialize)]
pub struct TimePatterns {
    pub by_hour: Vec<HourStat>,
    pub by_day: Vec<DayStat>,
}

async fn get_time_patterns(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<DaysQuery>,
) -> Result<Json<TimePatterns>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.min(90).max(1);

    // Sessions by hour of day
    let by_hour = sqlx::query_as::<_, HourStat>(
        "SELECT
            EXTRACT(HOUR FROM start_time)::int as hour,
            COUNT(*) as count
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
         GROUP BY hour
         ORDER BY hour"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(&state.pool)
    .await?;

    // Sessions by day of week
    let by_day = sqlx::query_as::<_, DayStat>(
        "SELECT
            TO_CHAR(start_time, 'Dy') as day,
            COUNT(*) as count
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
         GROUP BY day, EXTRACT(DOW FROM start_time)
         ORDER BY EXTRACT(DOW FROM start_time)"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(TimePatterns { by_hour, by_day }))
}

// ═══════════════════════════════════════════════════════════════════════════════
// Screen Size Distribution
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct ScreenStat {
    pub resolution: Option<String>,
    pub count: i64,
    pub percentage: f64,
}

async fn get_screen_sizes(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<DaysQuery>,
) -> Result<Json<Vec<ScreenStat>>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.min(90).max(1);

    let screens = sqlx::query_as::<_, ScreenStat>(
        "WITH total AS (
            SELECT COUNT(*)::float8 as cnt FROM sessions
            WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
        )
        SELECT
            CONCAT(metadata->>'screenWidth', 'x', metadata->>'screenHeight') as resolution,
            COUNT(*) as count,
            COALESCE(100.0 * COUNT(*) / NULLIF((SELECT cnt FROM total), 0), 0) as percentage
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
           AND metadata->>'screenWidth' IS NOT NULL
         GROUP BY resolution
         ORDER BY count DESC
         LIMIT 10"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(screens))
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
// Top Pages / Referrers
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct TopPage {
    pub url: Option<String>,
    pub views: i64,
    pub avg_duration_ms: Option<i64>,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct TopReferrer {
    pub referrer: Option<String>,
    pub count: i64,
    pub percentage: f64,
}

#[derive(Serialize)]
pub struct PagesResponse {
    pub top_pages: Vec<TopPage>,
    pub top_referrers: Vec<TopReferrer>,
}

async fn get_top_pages(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<DaysQuery>,
) -> Result<Json<PagesResponse>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.min(90).max(1);
    let pool = &state.pool;

    let top_pages_fut = sqlx::query_as::<_, TopPage>(
        "SELECT
            metadata->>'url' as url,
            COUNT(*) as views,
            AVG(EXTRACT(EPOCH FROM (COALESCE(end_time, NOW()) - start_time)) * 1000)::bigint as avg_duration_ms
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
           AND metadata->>'url' IS NOT NULL
         GROUP BY metadata->>'url'
         ORDER BY views DESC
         LIMIT 10"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool);

    let top_referrers_fut = sqlx::query_as::<_, TopReferrer>(
        "WITH total AS (
            SELECT COUNT(*)::float8 as cnt FROM sessions
            WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
              AND metadata->>'referrer' IS NOT NULL AND metadata->>'referrer' != ''
        )
        SELECT
            metadata->>'referrer' as referrer,
            COUNT(*) as count,
            COALESCE(100.0 * COUNT(*) / NULLIF((SELECT cnt FROM total), 0), 0) as percentage
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
           AND metadata->>'referrer' IS NOT NULL AND metadata->>'referrer' != ''
         GROUP BY metadata->>'referrer'
         ORDER BY count DESC
         LIMIT 10"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool);

    let (top_pages, top_referrers) = tokio::try_join!(top_pages_fut, top_referrers_fut)?;

    Ok(Json(PagesResponse { top_pages, top_referrers }))
}

// ═══════════════════════════════════════════════════════════════════════════════
// Recent Users (identified sessions)
// ═══════════════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct RecentUser {
    pub user_identifier: Option<String>,
    pub session_count: i64,
    pub total_events: i64,
    pub last_seen: chrono::DateTime<chrono::Utc>,
    pub country: Option<String>,
}

async fn get_recent_users(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<DaysQuery>,
) -> Result<Json<Vec<RecentUser>>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.min(90).max(1);

    let users = sqlx::query_as::<_, RecentUser>(
        "SELECT
            user_identifier,
            COUNT(*) as session_count,
            SUM(total_events) as total_events,
            MAX(start_time) as last_seen,
            (array_agg(metadata->>'country' ORDER BY start_time DESC))[1] as country
         FROM sessions
         WHERE project_id = $1 AND created_at > NOW() - INTERVAL '1 day' * $2::int
           AND user_identifier IS NOT NULL
         GROUP BY user_identifier
         ORDER BY last_seen DESC
         LIMIT 20"
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(users))
}

// ═══════════════════════════════════════════════════════════════════════════════
// Search Sessions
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
    pub country: Option<String>,
    pub city: Option<String>,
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
            metadata->>'url' as url,
            metadata->>'country' as country,
            metadata->>'city' as city
         FROM sessions
         WHERE project_id = $1 AND (
            user_identifier ILIKE $2
            OR visitor_id ILIKE $2
            OR metadata->>'url' ILIKE $2
            OR metadata->>'city' ILIKE $2
            OR metadata->>'country' ILIKE $2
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
        .route("/api/v1/projects/{project_id}/insights/stats", get(get_session_stats))
        .route("/api/v1/projects/{project_id}/insights/devices", get(get_device_breakdown))
        .route("/api/v1/projects/{project_id}/insights/time", get(get_time_patterns))
        .route("/api/v1/projects/{project_id}/insights/screens", get(get_screen_sizes))
        .route("/api/v1/projects/{project_id}/insights/geo", get(get_geo_distribution))
        .route("/api/v1/projects/{project_id}/insights/pages", get(get_top_pages))
        .route("/api/v1/projects/{project_id}/insights/users", get(get_recent_users))
        .route("/api/v1/projects/{project_id}/search", get(search_sessions))
}
