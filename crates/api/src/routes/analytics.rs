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

#[derive(Deserialize)]
struct AnalyticsQuery {
    days: Option<i32>,
}

#[derive(Serialize)]
struct ProjectAnalyticsResponse {
    sessions_per_day: Vec<DayCount>,
    device_breakdown: Vec<NameCount>,
    connection_breakdown: Vec<NameCount>,
    browser_breakdown: Vec<NameCount>,
    os_breakdown: Vec<NameCount>,
    geo_breakdown: Vec<GeoEntry>,
    screen_breakdown: Vec<NameCount>,
    referrer_breakdown: Vec<NameCount>,
    language_breakdown: Vec<NameCount>,
    color_scheme_breakdown: Vec<NameCount>,
    peak_hours: Vec<HourCount>,
    top_pages: Vec<NameCount>,
    day_of_week: Vec<NameCount>,
    session_depth: Vec<NameCount>,
    new_vs_returning: Vec<NameCount>,
    totals: Totals,
}

#[derive(Serialize, sqlx::FromRow)]
struct DayCount {
    date: chrono::NaiveDate,
    count: i64,
}

#[derive(Serialize, sqlx::FromRow)]
struct NameCount {
    name: String,
    count: i64,
}

#[derive(Serialize, sqlx::FromRow)]
struct GeoEntry {
    country: String,
    country_code: Option<String>,
    city: Option<String>,
    count: i64,
}

#[derive(Serialize, sqlx::FromRow)]
struct HourCount {
    hour: i32,
    count: i64,
}

#[derive(Serialize)]
struct Totals {
    sessions: i64,
    events: i64,
    avg_duration_ms: i64,
    avg_events_per_session: f64,
    bounce_rate: f64,
    unique_visitors: i64,
    return_visitor_rate: f64,
    avg_session_depth: f64,
    error_rate: f64,
    first_interaction_ms: i64,
    avg_data_transfer_kb: f64,
}

async fn get_project_analytics(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<AnalyticsQuery>,
) -> Result<Json<ProjectAnalyticsResponse>, AppError> {
    // Verify access
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let days = params.days.unwrap_or(30).max(1).min(365);
    let pool = &state.pool;

    // Run all queries in parallel
    let (
        sessions_per_day,
        device_breakdown,
        connection_breakdown,
        browser_breakdown,
        os_breakdown,
        geo_breakdown,
        screen_breakdown,
        referrer_breakdown,
        language_breakdown,
        color_scheme_breakdown,
        peak_hours,
        top_pages,
        day_of_week,
        session_depth,
        new_vs_returning,
        totals_row,
    ) = tokio::try_join!(
        // Sessions per day
        sqlx::query_as::<_, DayCount>(
            r#"SELECT d::date AS date, COUNT(s.id) AS count
               FROM generate_series(CURRENT_DATE - ($2::int || ' days')::interval, CURRENT_DATE, '1 day') d
               LEFT JOIN sessions s ON s.created_at::date = d::date
                 AND s.project_id = $1
                 AND s.metadata->>'userAgent' IS NOT NULL
               GROUP BY d::date ORDER BY d::date"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Device breakdown
        sqlx::query_as::<_, NameCount>(
            r#"SELECT
                CASE
                    WHEN metadata->>'userAgent' ILIKE '%tablet%' OR metadata->>'userAgent' ILIKE '%iPad%' THEN 'Tablet'
                    WHEN metadata->>'userAgent' ILIKE '%mobile%' OR metadata->>'userAgent' ILIKE '%iPhone%'
                         OR metadata->>'userAgent' ILIKE '%Android%' THEN 'Mobile'
                    ELSE 'Desktop'
                END AS name, COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
               GROUP BY name ORDER BY count DESC"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Connection breakdown
        sqlx::query_as::<_, NameCount>(
            r#"SELECT COALESCE(NULLIF(metadata->>'connectionType', ''), 'unknown') AS name,
                COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
               GROUP BY name ORDER BY count DESC LIMIT 10"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Browser breakdown
        sqlx::query_as::<_, NameCount>(
            r#"SELECT
                CASE
                    WHEN metadata->>'userAgent' ILIKE '%Edg/%' THEN 'Edge'
                    WHEN metadata->>'userAgent' ILIKE '%OPR/%' OR metadata->>'userAgent' ILIKE '%Opera%' THEN 'Opera'
                    WHEN metadata->>'userAgent' ILIKE '%Firefox/%' THEN 'Firefox'
                    WHEN metadata->>'userAgent' ILIKE '%CriOS%' OR metadata->>'userAgent' ILIKE '%Chrome/%' THEN 'Chrome'
                    WHEN metadata->>'userAgent' ILIKE '%Safari/%' AND metadata->>'userAgent' NOT ILIKE '%Chrome%' THEN 'Safari'
                    ELSE 'Other'
                END AS name, COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
               GROUP BY name ORDER BY count DESC"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // OS breakdown
        sqlx::query_as::<_, NameCount>(
            r#"SELECT
                CASE
                    WHEN metadata->>'userAgent' ILIKE '%Android%' THEN 'Android'
                    WHEN metadata->>'userAgent' ILIKE '%iPhone%' OR metadata->>'userAgent' ILIKE '%iPad%' THEN 'iOS'
                    WHEN metadata->>'userAgent' ILIKE '%Windows%' THEN 'Windows'
                    WHEN metadata->>'userAgent' ILIKE '%Mac OS%' THEN 'macOS'
                    WHEN metadata->>'userAgent' ILIKE '%Linux%' AND metadata->>'userAgent' NOT ILIKE '%Android%' THEN 'Linux'
                    WHEN metadata->>'userAgent' ILIKE '%CrOS%' THEN 'Chrome OS'
                    ELSE 'Other'
                END AS name, COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
               GROUP BY name ORDER BY count DESC"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Geo breakdown
        sqlx::query_as::<_, GeoEntry>(
            r#"SELECT
                COALESCE(metadata->>'country', 'Unknown') AS country,
                metadata->>'countryCode' AS country_code,
                metadata->>'city' AS city,
                COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
               GROUP BY country, country_code, city
               ORDER BY count DESC LIMIT 20"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Screen breakdown
        sqlx::query_as::<_, NameCount>(
            r#"SELECT
                CONCAT(metadata->>'screenWidth', 'x', metadata->>'screenHeight') AS name,
                COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
                 AND metadata->>'screenWidth' IS NOT NULL
               GROUP BY name ORDER BY count DESC LIMIT 10"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Referrer breakdown
        sqlx::query_as::<_, NameCount>(
            r#"SELECT
                CASE
                    WHEN metadata->>'referrer' IS NULL OR metadata->>'referrer' = '' THEN 'Direct'
                    ELSE SPLIT_PART(REPLACE(REPLACE(metadata->>'referrer', 'https://', ''), 'http://', ''), '/', 1)
                END AS name,
                COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
               GROUP BY name ORDER BY count DESC LIMIT 10"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Language breakdown
        sqlx::query_as::<_, NameCount>(
            r#"SELECT
                COALESCE(SPLIT_PART(metadata->>'language', '-', 1), 'unknown') AS name,
                COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
               GROUP BY name ORDER BY count DESC LIMIT 10"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Color scheme
        sqlx::query_as::<_, NameCount>(
            r#"SELECT
                COALESCE(metadata->>'colorScheme', 'unknown') AS name,
                COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
               GROUP BY name ORDER BY count DESC"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Peak hours
        sqlx::query_as::<_, HourCount>(
            r#"SELECT
                EXTRACT(HOUR FROM created_at)::int AS hour,
                COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
               GROUP BY hour ORDER BY hour"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Top pages
        sqlx::query_as::<_, NameCount>(
            r#"SELECT
                COALESCE(metadata->>'url', 'unknown') AS name,
                COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
               GROUP BY name ORDER BY count DESC LIMIT 15"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Day of week
        sqlx::query_as::<_, NameCount>(
            r#"SELECT
                CASE EXTRACT(DOW FROM created_at)::int
                    WHEN 0 THEN 'Sun' WHEN 1 THEN 'Mon' WHEN 2 THEN 'Tue'
                    WHEN 3 THEN 'Wed' WHEN 4 THEN 'Thu' WHEN 5 THEN 'Fri' WHEN 6 THEN 'Sat'
                END AS name,
                COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
               GROUP BY EXTRACT(DOW FROM created_at)::int, name
               ORDER BY EXTRACT(DOW FROM created_at)::int"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Session depth (pages per session bucketed)
        sqlx::query_as::<_, NameCount>(
            r#"SELECT
                CASE
                    WHEN total_events < 5 THEN '1-4 events'
                    WHEN total_events < 20 THEN '5-19 events'
                    WHEN total_events < 50 THEN '20-49 events'
                    WHEN total_events < 100 THEN '50-99 events'
                    ELSE '100+ events'
                END AS name,
                COUNT(*) AS count
               FROM sessions
               WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                 AND metadata->>'userAgent' IS NOT NULL
               GROUP BY name ORDER BY MIN(total_events)"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // New vs returning visitors
        sqlx::query_as::<_, NameCount>(
            r#"WITH visitor_first AS (
                SELECT visitor_id, MIN(created_at) AS first_seen
                FROM sessions WHERE project_id = $1 AND metadata->>'userAgent' IS NOT NULL
                GROUP BY visitor_id
              )
              SELECT
                CASE
                    WHEN vf.first_seen >= CURRENT_DATE - ($2::int || ' days')::interval THEN 'New'
                    ELSE 'Returning'
                END AS name,
                COUNT(DISTINCT s.visitor_id) AS count
              FROM sessions s
              JOIN visitor_first vf ON vf.visitor_id = s.visitor_id
              WHERE s.project_id = $1 AND s.created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                AND s.metadata->>'userAgent' IS NOT NULL
              GROUP BY name"#
        ).bind(project_id).bind(days).fetch_all(pool),

        // Totals (extended)
        sqlx::query_as::<_, (i64, i64, Option<i64>, f64, f64, i64, f64, f64, f64, Option<i64>, f64)>(
            r#"WITH base AS (
                SELECT *,
                    EXTRACT(EPOCH FROM (COALESCE(end_time, start_time) - start_time)) AS dur_s
                FROM sessions
                WHERE project_id = $1 AND created_at >= CURRENT_DATE - ($2::int || ' days')::interval
                  AND metadata->>'userAgent' IS NOT NULL
              ),
              visitor_first AS (
                SELECT visitor_id, MIN(created_at) AS first_seen
                FROM sessions WHERE project_id = $1 AND metadata->>'userAgent' IS NOT NULL
                GROUP BY visitor_id
              )
              SELECT
                COUNT(*) AS sessions,
                COALESCE(SUM(b.total_events)::bigint, 0) AS events,
                AVG(dur_s * 1000)::bigint AS avg_duration_ms,
                CASE WHEN COUNT(*) > 0 THEN COALESCE(SUM(b.total_events)::float / COUNT(*), 0) ELSE 0 END AS avg_events,
                CASE WHEN COUNT(*) > 0
                    THEN COUNT(*) FILTER (WHERE dur_s < 10 AND b.total_events < 3)::float / COUNT(*)
                    ELSE 0
                END AS bounce_rate,
                COUNT(DISTINCT b.visitor_id) AS unique_visitors,
                CASE WHEN COUNT(DISTINCT b.visitor_id) > 0
                    THEN COUNT(DISTINCT b.visitor_id) FILTER (
                        WHERE vf.first_seen < CURRENT_DATE - ($2::int || ' days')::interval
                    )::float / COUNT(DISTINCT b.visitor_id)
                    ELSE 0
                END AS return_visitor_rate,
                CASE WHEN COUNT(*) > 0 THEN AVG(b.total_events::float) ELSE 0 END AS avg_depth,
                CASE WHEN COUNT(*) > 0
                    THEN COUNT(*) FILTER (WHERE b.error_count > 0)::float / COUNT(*)
                    ELSE 0
                END AS error_rate,
                AVG(EXTRACT(EPOCH FROM (b.first_interaction_at - b.start_time)) * 1000)
                    FILTER (WHERE b.first_interaction_at IS NOT NULL)::bigint AS first_interaction_ms,
                CASE WHEN COUNT(*) > 0
                    THEN AVG(b.total_transfer_bytes::float / 1024.0)
                    ELSE 0
                END AS avg_data_transfer_kb
              FROM base b
              LEFT JOIN visitor_first vf ON vf.visitor_id = b.visitor_id"#
        ).bind(project_id).bind(days).fetch_one(pool),
    )?;

    Ok(Json(ProjectAnalyticsResponse {
        sessions_per_day,
        device_breakdown,
        connection_breakdown,
        browser_breakdown,
        os_breakdown,
        geo_breakdown,
        screen_breakdown,
        referrer_breakdown,
        language_breakdown,
        color_scheme_breakdown,
        peak_hours,
        top_pages,
        day_of_week,
        session_depth,
        new_vs_returning,
        totals: Totals {
            sessions: totals_row.0,
            events: totals_row.1,
            avg_duration_ms: totals_row.2.unwrap_or(0),
            avg_events_per_session: totals_row.3,
            bounce_rate: totals_row.4,
            unique_visitors: totals_row.5,
            return_visitor_rate: totals_row.6,
            avg_session_depth: totals_row.7,
            error_rate: totals_row.8,
            first_interaction_ms: totals_row.9.unwrap_or(0),
            avg_data_transfer_kb: totals_row.10,
        },
    }))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/projects/{project_id}/analytics", get(get_project_analytics))
}
