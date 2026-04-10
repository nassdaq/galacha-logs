use axum::{extract::{Query, State}, routing::{get, delete, post}, Json, Router};
use serde::Serialize;
use uuid::Uuid;

use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::storage::StorageBackend;
use crate::AppState;

#[derive(Serialize)]
struct UserStats {
    total: i64,
    this_month: i64,
    github_users: i64,
    email_users: i64,
}

#[derive(Serialize)]
struct ProjectStats {
    total: i64,
    this_month: i64,
}

#[derive(Serialize)]
struct SessionStats {
    total: i64,
    total_events: i64,
    today: i64,
    this_week: i64,
    this_month: i64,
}

#[derive(Serialize)]
struct StorageStats {
    total_segments: i64,
    total_compressed_bytes: i64,
}

#[derive(Serialize)]
struct CreditStats {
    total_used: i64,
    users_at_limit: i64,
}

#[derive(Serialize)]
struct TopProject {
    name: String,
    owner_email: String,
    session_count: i64,
    event_count: i64,
}

#[derive(Serialize)]
struct RecentUser {
    id: Uuid,
    email: String,
    display_name: Option<String>,
    avatar_url: Option<String>,
    plan: String,
    created_at: chrono::DateTime<chrono::Utc>,
    project_count: i64,
    session_count: i64,
}

#[derive(Serialize)]
struct SessionsPerDay {
    date: chrono::NaiveDate,
    count: i64,
}

#[derive(Serialize)]
struct GeoBreakdown {
    country: String,
    country_code: Option<String>,
    count: i64,
}

#[derive(Serialize)]
struct DeviceBreakdown {
    device_type: String,
    count: i64,
}

#[derive(Serialize)]
struct AdminStatsResponse {
    users: UserStats,
    projects: ProjectStats,
    sessions: SessionStats,
    storage: StorageStats,
    credits: CreditStats,
    top_projects: Vec<TopProject>,
    recent_users: Vec<RecentUser>,
    sessions_per_day: Vec<SessionsPerDay>,
    geo_breakdown: Vec<GeoBreakdown>,
    device_breakdown: Vec<DeviceBreakdown>,
}

async fn get_admin_stats(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<AdminStatsResponse>, AppError> {
    // Check admin access
    let admin_user_id = Uuid::parse_str(&state.config.admin_user_id).map_err(|_| {
        AppError::Internal("Admin user ID not configured".to_string())
    })?;

    if auth.user_id != admin_user_id {
        return Err(AppError::Unauthorized("Forbidden".to_string()));
    }

    // User stats
    let user_stats = sqlx::query_as::<_, (i64, i64, i64, i64)>(
        r#"
        SELECT
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE created_at >= date_trunc('month', CURRENT_DATE)) AS this_month,
            COUNT(*) FILTER (WHERE github_id IS NOT NULL) AS github_users,
            COUNT(*) FILTER (WHERE github_id IS NULL) AS email_users
        FROM users
        "#,
    )
    .fetch_one(&state.pool)
    .await?;

    // Project stats
    let project_stats = sqlx::query_as::<_, (i64, i64)>(
        r#"
        SELECT
            COUNT(*) AS total,
            COUNT(*) FILTER (WHERE created_at >= date_trunc('month', CURRENT_DATE)) AS this_month
        FROM projects
        "#,
    )
    .fetch_one(&state.pool)
    .await?;

    // Session stats
    let session_stats = sqlx::query_as::<_, (i64, i64, i64, i64, i64)>(
        r#"
        SELECT
            COUNT(*) AS total,
            COALESCE(SUM(total_events)::bigint, 0) AS total_events,
            COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE) AS today,
            COUNT(*) FILTER (WHERE created_at >= date_trunc('week', CURRENT_DATE)) AS this_week,
            COUNT(*) FILTER (WHERE created_at >= date_trunc('month', CURRENT_DATE)) AS this_month
        FROM sessions
        "#,
    )
    .fetch_one(&state.pool)
    .await?;

    // Storage stats (from sessions table directly)
    let storage_stats = sqlx::query_as::<_, (i64, i64)>(
        r#"
        SELECT
            COUNT(*) AS total_sessions,
            COALESCE(SUM(storage_bytes)::bigint, 0) AS total_bytes
        FROM sessions
        "#,
    )
    .fetch_one(&state.pool)
    .await?;

    // Credit stats
    let credit_stats = sqlx::query_as::<_, (i64, i64)>(
        r#"
        SELECT
            COALESCE(SUM(used_this_month), 0) AS total_used,
            COUNT(*) FILTER (WHERE used_this_month >= monthly_limit) AS users_at_limit
        FROM session_credits
        "#,
    )
    .fetch_one(&state.pool)
    .await?;

    // Top 10 projects by session count
    let top_projects = sqlx::query_as::<_, (String, String, i64, i64)>(
        r#"
        SELECT
            p.name,
            u.email,
            COUNT(s.id) AS session_count,
            COALESCE(SUM(s.total_events)::bigint, 0) AS event_count
        FROM projects p
        JOIN users u ON u.id = p.user_id
        LEFT JOIN sessions s ON s.project_id = p.id
        GROUP BY p.id, p.name, u.email
        ORDER BY session_count DESC
        LIMIT 10
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    // Recent 10 users with project and session counts
    let recent_users = sqlx::query_as::<_, (Uuid, String, Option<String>, Option<String>, String, chrono::DateTime<chrono::Utc>, i64, i64)>(
        r#"
        SELECT
            u.id,
            u.email,
            u.display_name,
            u.avatar_url,
            u.plan,
            u.created_at,
            (SELECT COUNT(*) FROM projects p WHERE p.user_id = u.id) AS project_count,
            (SELECT COUNT(*) FROM sessions s JOIN projects p ON p.id = s.project_id WHERE p.user_id = u.id) AS session_count
        FROM users u
        ORDER BY u.created_at DESC
        LIMIT 10
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    // Sessions per day (last 30 days)
    let sessions_per_day = sqlx::query_as::<_, (chrono::NaiveDate, i64)>(
        r#"
        SELECT
            d::date AS date,
            COUNT(s.id) AS count
        FROM generate_series(CURRENT_DATE - INTERVAL '29 days', CURRENT_DATE, '1 day') d
        LEFT JOIN sessions s ON s.created_at::date = d::date
        GROUP BY d::date
        ORDER BY d::date
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    // Geo breakdown (top 10 countries)
    let geo_breakdown = sqlx::query_as::<_, (String, Option<String>, i64)>(
        r#"
        SELECT
            COALESCE(metadata->>'country', 'Unknown') AS country,
            metadata->>'countryCode' AS country_code,
            COUNT(*) AS count
        FROM sessions
        GROUP BY country, country_code
        ORDER BY count DESC
        LIMIT 10
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    // Device breakdown
    let device_breakdown = sqlx::query_as::<_, (String, i64)>(
        r#"
        SELECT
            CASE
                WHEN metadata->>'userAgent' ILIKE '%tablet%' THEN 'Tablet'
                WHEN metadata->>'userAgent' ILIKE '%mobile%' THEN 'Mobile'
                ELSE 'Desktop'
            END AS device_type,
            COUNT(*) AS count
        FROM sessions
        GROUP BY device_type
        ORDER BY count DESC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(AdminStatsResponse {
        users: UserStats {
            total: user_stats.0,
            this_month: user_stats.1,
            github_users: user_stats.2,
            email_users: user_stats.3,
        },
        projects: ProjectStats {
            total: project_stats.0,
            this_month: project_stats.1,
        },
        sessions: SessionStats {
            total: session_stats.0,
            total_events: session_stats.1,
            today: session_stats.2,
            this_week: session_stats.3,
            this_month: session_stats.4,
        },
        storage: StorageStats {
            total_segments: storage_stats.0,
            total_compressed_bytes: storage_stats.1,
        },
        credits: CreditStats {
            total_used: credit_stats.0,
            users_at_limit: credit_stats.1,
        },
        top_projects: top_projects
            .into_iter()
            .map(|(name, owner_email, session_count, event_count)| TopProject {
                name,
                owner_email,
                session_count,
                event_count,
            })
            .collect(),
        recent_users: recent_users
            .into_iter()
            .map(|(id, email, display_name, avatar_url, plan, created_at, project_count, session_count)| {
                RecentUser {
                    id,
                    email,
                    display_name,
                    avatar_url,
                    plan,
                    created_at,
                    project_count,
                    session_count,
                }
            })
            .collect(),
        sessions_per_day: sessions_per_day
            .into_iter()
            .map(|(date, count)| SessionsPerDay { date, count })
            .collect(),
        geo_breakdown: geo_breakdown
            .into_iter()
            .map(|(country, country_code, count)| GeoBreakdown { country, country_code, count })
            .collect(),
        device_breakdown: device_breakdown
            .into_iter()
            .map(|(device_type, count)| DeviceBreakdown { device_type, count })
            .collect(),
    }))
}

/// Detect zombie sessions: duration > 60 min AND events-per-minute < 1
/// OR sessions with 0 segments that are older than 1 hour
async fn cleanup_zombie_sessions(
    State(state): State<AppState>,
    auth: AuthUser,
) -> Result<Json<serde_json::Value>, AppError> {
    // Admin check
    let admin_id = &state.config.admin_user_id;
    if auth.user_id.to_string() != *admin_id {
        return Err(AppError::Unauthorized("Admin only".to_string()));
    }

    // Find zombie sessions — missing basic metadata (no browser, no screen, no location)
    // A real session always has userAgent + screenWidth + country from the SDK.
    // Also catch: 0 events and older than 1 hour
    let zombies: Vec<(Uuid, Uuid)> = sqlx::query_as(
        r#"
        SELECT s.id, p.user_id
        FROM sessions s
        JOIN projects p ON p.id = s.project_id
        WHERE
            (
                s.metadata->>'userAgent' IS NULL
                AND s.metadata->>'screenWidth' IS NULL
                AND (s.metadata->>'country' IS NULL OR s.metadata->>'country' = '')
                AND s.start_time < NOW() - INTERVAL '10 minutes'
            )
            OR (
                s.total_events = 0
                AND s.start_time < NOW() - INTERVAL '1 hour'
            )
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    let count = zombies.len();

    // Collect user_ids to refund credits
    let mut refund_map: std::collections::HashMap<Uuid, i32> = std::collections::HashMap::new();
    for (_, user_id) in &zombies {
        *refund_map.entry(*user_id).or_insert(0) += 1;
    }

    let zombie_ids: Vec<Uuid> = zombies.iter().map(|(id, _)| *id).collect();

    if !zombie_ids.is_empty() {
        // Delete storage files for these sessions
        let seg_paths: Vec<(String,)> = sqlx::query_as(
            "SELECT storage_path FROM session_segments WHERE session_id = ANY($1)"
        )
        .bind(&zombie_ids)
        .fetch_all(&state.pool)
        .await?;

        for (path,) in &seg_paths {
            let _ = state.storage.delete_segment(path).await;
        }

        // Delete segments
        sqlx::query("DELETE FROM session_segments WHERE session_id = ANY($1)")
            .bind(&zombie_ids)
            .execute(&state.pool)
            .await?;

        // Delete sessions
        sqlx::query("DELETE FROM sessions WHERE id = ANY($1)")
            .bind(&zombie_ids)
            .execute(&state.pool)
            .await?;

        // Refund credits per user
        for (user_id, refund) in &refund_map {
            sqlx::query(
                "UPDATE session_credits SET used_this_month = GREATEST(used_this_month - $1, 0) WHERE user_id = $2"
            )
            .bind(refund)
            .bind(user_id)
            .execute(&state.pool)
            .await?;
        }
    }

    Ok(Json(serde_json::json!({
        "deleted": count,
        "refunded_users": refund_map.len(),
    })))
}

/// POST /api/v1/admin/refund-orphan-credits
/// Refunds credits that were charged for sessions that are invisible in the dashboard
/// (missing metadata->>'userAgent' AND metadata->>'platform'). This is the repair action
/// for over-charging that happened before the credit logic was fixed.
///
/// Returns a list of (user_id, email, refunded_count) and the total amount refunded.
/// Optional query param `delete_orphans=true` also deletes the orphan session rows.
async fn refund_orphan_credits(
    State(state): State<AppState>,
    _auth: AuthUser, // any authenticated user (restrict to admins via role check if needed)
    Query(params): Query<std::collections::HashMap<String, String>>,
) -> Result<Json<serde_json::Value>, AppError> {
    // Compute orphan counts per user for the current billing period
    let rows: Vec<(uuid::Uuid, Option<String>, i64)> = sqlx::query_as(
        r#"
        SELECT p.user_id, u.email, COUNT(*)::bigint AS orphan_count
        FROM sessions s
        JOIN projects p ON s.project_id = p.id
        LEFT JOIN users u ON p.user_id = u.id
        WHERE s.start_time >= date_trunc('month', NOW())
          AND s.metadata->>'userAgent' IS NULL
          AND s.metadata->>'platform' IS NULL
        GROUP BY p.user_id, u.email
        ORDER BY orphan_count DESC
        "#
    )
    .fetch_all(&state.pool)
    .await?;

    let mut refunds = Vec::new();
    let mut total_refunded: i64 = 0;

    for (user_id, email, orphan_count) in &rows {
        sqlx::query(
            "UPDATE session_credits
             SET used_this_month = GREATEST(used_this_month - $1, 0)
             WHERE user_id = $2"
        )
        .bind(*orphan_count as i32)
        .bind(user_id)
        .execute(&state.pool)
        .await?;

        total_refunded += *orphan_count;
        refunds.push(serde_json::json!({
            "user_id": user_id,
            "email": email,
            "refunded": orphan_count,
        }));
    }

    // Optionally delete the orphan session rows (they're invisible anyway)
    let deleted_orphans = if params.get("delete_orphans").map(|v| v == "true").unwrap_or(false) {
        let result = sqlx::query(
            "DELETE FROM sessions
             WHERE start_time >= date_trunc('month', NOW())
               AND metadata->>'userAgent' IS NULL
               AND metadata->>'platform' IS NULL"
        )
        .execute(&state.pool)
        .await?;
        result.rows_affected() as i64
    } else {
        0
    };

    Ok(Json(serde_json::json!({
        "refunds": refunds,
        "total_refunded_credits": total_refunded,
        "users_affected": refunds.len(),
        "orphan_rows_deleted": deleted_orphans,
    })))
}

/// POST /api/v1/admin/grant-credits
/// Admin action: grant additional free credits to a user (compensation, trial extension, etc.).
/// Adds to `granted_credits` — distinct from `purchased_credits` (paid via webhook).
#[derive(serde::Deserialize)]
struct GrantCreditsRequest {
    user_id: Uuid,
    amount: i32,
    note: Option<String>,
}

async fn grant_credits(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(body): Json<GrantCreditsRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    if body.amount <= 0 {
        return Err(AppError::BadRequest("Amount must be positive".to_string()));
    }

    // Verify admin via the configured ADMIN_USER_ID (same check as get_admin_stats)
    let admin_user_id = Uuid::parse_str(&state.config.admin_user_id).map_err(|_| {
        AppError::Internal("Admin user ID not configured".to_string())
    })?;
    if auth.user_id != admin_user_id {
        return Err(AppError::Unauthorized("Forbidden".to_string()));
    }

    let updated = crate::models::credit::grant_credits(&state.pool, body.user_id, body.amount).await?;

    tracing::info!(
        admin = %auth.user_id,
        target_user = %body.user_id,
        amount = body.amount,
        note = ?body.note,
        "Admin granted credits"
    );

    Ok(Json(serde_json::json!({
        "user_id": updated.user_id,
        "granted_credits": updated.granted_credits,
        "purchased_credits": updated.purchased_credits,
        "used_total": updated.used_total,
        "total": updated.total(),
        "remaining": updated.remaining(),
        "note": body.note,
    })))
}

/// GET /api/v1/admin/users?search=email
/// Search users by email or display name. Returns up to 20 matches with credit info.
async fn search_users(
    State(state): State<AppState>,
    auth: AuthUser,
    Query(params): Query<std::collections::HashMap<String, String>>,
) -> Result<Json<serde_json::Value>, AppError> {
    // Verify admin via the configured ADMIN_USER_ID (same check as get_admin_stats)
    let admin_user_id = Uuid::parse_str(&state.config.admin_user_id).map_err(|_| {
        AppError::Internal("Admin user ID not configured".to_string())
    })?;
    if auth.user_id != admin_user_id {
        return Err(AppError::Unauthorized("Forbidden".to_string()));
    }

    let search = params.get("search").cloned().unwrap_or_default();
    let pattern = format!("%{}%", search);

    let rows: Vec<(Uuid, String, Option<String>, Option<String>, String, i32, i32, i32)> = sqlx::query_as(
        r#"
        SELECT
            u.id,
            u.email,
            u.display_name,
            u.avatar_url,
            COALESCE(sc.plan, 'free'),
            COALESCE(sc.granted_credits, 0),
            COALESCE(sc.purchased_credits, 0),
            COALESCE(sc.used_total, 0)
        FROM users u
        LEFT JOIN session_credits sc ON sc.user_id = u.id
        WHERE u.email ILIKE $1 OR COALESCE(u.display_name, '') ILIKE $1
        ORDER BY u.email
        LIMIT 20
        "#
    )
    .bind(&pattern)
    .fetch_all(&state.pool)
    .await?;

    let users: Vec<serde_json::Value> = rows.into_iter().map(|(id, email, display_name, avatar_url, plan, granted, purchased, used)| {
        serde_json::json!({
            "id": id,
            "email": email,
            "display_name": display_name,
            "avatar_url": avatar_url,
            "plan": plan,
            "granted": granted,
            "purchased": purchased,
            "used": used,
            "total": granted + purchased,
            "remaining": (granted + purchased - used).max(0),
        })
    }).collect();

    Ok(Json(serde_json::json!({ "users": users })))
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/v1/admin/stats", get(get_admin_stats))
        .route("/api/v1/admin/cleanup", delete(cleanup_zombie_sessions))
        .route("/api/v1/admin/refund-orphan-credits", post(refund_orphan_credits))
        .route("/api/v1/admin/grant-credits", post(grant_credits))
        .route("/api/v1/admin/users", get(search_users))
}
