//! Intelligence API — expose the understanding layer to the dashboard.
//!
//! Endpoints (all scoped to a project, require auth):
//!
//!   GET  /api/v1/projects/:id/intelligence/understandings
//!        List sessions with classifier output. Filters: intent, outcome,
//!        bucket_fingerprint, sort by value/friction/recent.
//!
//!   GET  /api/v1/projects/:id/intelligence/buckets
//!        List buckets with sample counts + cached LLM narrative.
//!        Sort by size / impact / friction.
//!
//!   GET  /api/v1/projects/:id/intelligence/buckets/:fingerprint
//!        Drill into one bucket: the sessions in it, full LLM narrative.
//!
//!   GET  /api/v1/projects/:id/intelligence/sessions/:session_id
//!        Full features + understanding + bucket narrative for one session.
//!
//!   GET  /api/v1/projects/:id/intelligence/overview
//!        Aggregate counts by intent/outcome/stage + top friction tags.
//!
//!   GET  /api/v1/projects/:id/intelligence/config
//!   POST /api/v1/projects/:id/intelligence/config
//!        Read/write the per-project `IntentConfig`.

use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use uuid::Uuid;

use crate::error::AppError;
use crate::intelligence::pipeline::regenerate_bucket_narrative;
use crate::intelligence::report::generate_pdf_report;
use crate::middleware::auth::AuthUser;
use crate::models::project;
use crate::AppState;

// ══════════════════════════════════════════════════════════════════════
// Common params
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Deserialize)]
pub struct ListParams {
    pub intent: Option<String>,
    pub outcome: Option<String>,
    pub bucket: Option<String>,
    pub sort: Option<String>, // value | friction | recent
    #[serde(default = "default_limit")]
    pub limit: i64,
}

fn default_limit() -> i64 {
    20
}

// ══════════════════════════════════════════════════════════════════════
// Understandings list
// ══════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct UnderstandingRow {
    pub session_id: Uuid,
    pub intent_label: String,
    pub intent_kind: String,
    pub outcome: String,
    pub journey_stage: String,
    pub value_score: f32,
    pub friction_score: f32,
    pub friction_tags: Vec<String>,
    pub bucket_fingerprint: String,
    pub bucket_label: String,
    pub narrative: String,
    pub computed_at: chrono::DateTime<chrono::Utc>,
}

async fn list_understandings(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<ListParams>,
) -> Result<Json<Vec<UnderstandingRow>>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let limit = params.limit.clamp(1, 200);

    let order_clause = match params.sort.as_deref() {
        Some("friction") => "friction_score DESC",
        Some("recent") => "computed_at DESC",
        _ => "value_score DESC",
    };

    let sql = format!(
        r#"
        SELECT session_id, intent_label, intent_kind, outcome, journey_stage,
               value_score, friction_score, friction_tags,
               bucket_fingerprint, bucket_label, narrative, computed_at
        FROM session_understandings
        WHERE project_id = $1
          AND ($2::text IS NULL OR intent_label = $2)
          AND ($3::text IS NULL OR outcome = $3)
          AND ($4::text IS NULL OR bucket_fingerprint = $4)
        ORDER BY {order_clause}
        LIMIT $5
        "#
    );

    let rows = sqlx::query_as::<_, UnderstandingRow>(&sql)
        .bind(project_id)
        .bind(params.intent.as_deref())
        .bind(params.outcome.as_deref())
        .bind(params.bucket.as_deref())
        .bind(limit)
        .fetch_all(&state.pool)
        .await?;

    Ok(Json(rows))
}

// ══════════════════════════════════════════════════════════════════════
// Buckets list
// ══════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct BucketRow {
    pub bucket_fingerprint: String,
    pub bucket_label: String,
    pub intent_label: String,
    pub outcome: String,
    pub device_class: String,
    pub network_quality: String,
    pub sample_size: i64,
    pub avg_value_score: f32,
    pub avg_friction_score: f32,
    pub representative_session_id: Option<Uuid>,
    pub llm_narrative: Option<String>,
    pub llm_hypothesis: Option<String>,
    pub llm_recommended_fix: Option<String>,
    pub llm_model: Option<String>,
    pub llm_generated_at: Option<chrono::DateTime<chrono::Utc>>,
    pub first_seen_at: chrono::DateTime<chrono::Utc>,
    pub last_seen_at: chrono::DateTime<chrono::Utc>,
}

async fn list_buckets(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<ListParams>,
) -> Result<Json<Vec<BucketRow>>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let limit = params.limit.clamp(1, 200);
    let order_clause = match params.sort.as_deref() {
        Some("friction") => "avg_friction_score DESC, sample_size DESC",
        Some("size") => "sample_size DESC",
        Some("recent") => "last_seen_at DESC",
        _ => "avg_value_score DESC, sample_size DESC",
    };

    let sql = format!(
        r#"
        SELECT bucket_fingerprint, bucket_label, intent_label, outcome,
               device_class, network_quality,
               sample_size, avg_value_score, avg_friction_score,
               representative_session_id,
               llm_narrative, llm_hypothesis, llm_recommended_fix,
               llm_model, llm_generated_at,
               first_seen_at, last_seen_at
        FROM session_buckets
        WHERE project_id = $1
          AND ($2::text IS NULL OR intent_label = $2)
          AND ($3::text IS NULL OR outcome = $3)
        ORDER BY {order_clause}
        LIMIT $4
        "#
    );

    let rows = sqlx::query_as::<_, BucketRow>(&sql)
        .bind(project_id)
        .bind(params.intent.as_deref())
        .bind(params.outcome.as_deref())
        .bind(limit)
        .fetch_all(&state.pool)
        .await?;

    Ok(Json(rows))
}

// ══════════════════════════════════════════════════════════════════════
// Bucket drilldown
// ══════════════════════════════════════════════════════════════════════

#[derive(Serialize)]
pub struct BucketDetail {
    pub bucket: BucketRow,
    pub sessions: Vec<UnderstandingRow>,
}

async fn get_bucket(
    State(state): State<AppState>,
    auth: AuthUser,
    Path((project_id, fingerprint)): Path<(Uuid, String)>,
) -> Result<Json<BucketDetail>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let bucket = sqlx::query_as::<_, BucketRow>(
        r#"
        SELECT bucket_fingerprint, bucket_label, intent_label, outcome,
               device_class, network_quality,
               sample_size, avg_value_score, avg_friction_score,
               representative_session_id,
               llm_narrative, llm_hypothesis, llm_recommended_fix,
               llm_model, llm_generated_at,
               first_seen_at, last_seen_at
        FROM session_buckets
        WHERE project_id = $1 AND bucket_fingerprint = $2
        "#,
    )
    .bind(project_id)
    .bind(&fingerprint)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound("bucket not found".to_string()))?;

    let sessions = sqlx::query_as::<_, UnderstandingRow>(
        r#"
        SELECT session_id, intent_label, intent_kind, outcome, journey_stage,
               value_score, friction_score, friction_tags,
               bucket_fingerprint, bucket_label, narrative, computed_at
        FROM session_understandings
        WHERE project_id = $1 AND bucket_fingerprint = $2
        ORDER BY computed_at DESC
        LIMIT 50
        "#,
    )
    .bind(project_id)
    .bind(&fingerprint)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(BucketDetail { bucket, sessions }))
}

// ══════════════════════════════════════════════════════════════════════
// Single session detail
// ══════════════════════════════════════════════════════════════════════

#[derive(Serialize)]
pub struct SessionIntelligence {
    pub understanding: Option<UnderstandingRow>,
    pub features: Option<JsonValue>,
    pub bucket: Option<BucketRow>,
}

async fn get_session_intelligence(
    State(state): State<AppState>,
    auth: AuthUser,
    Path((project_id, session_id)): Path<(Uuid, Uuid)>,
) -> Result<Json<SessionIntelligence>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let understanding = sqlx::query_as::<_, UnderstandingRow>(
        r#"
        SELECT session_id, intent_label, intent_kind, outcome, journey_stage,
               value_score, friction_score, friction_tags,
               bucket_fingerprint, bucket_label, narrative, computed_at
        FROM session_understandings
        WHERE project_id = $1 AND session_id = $2
        "#,
    )
    .bind(project_id)
    .bind(session_id)
    .fetch_optional(&state.pool)
    .await?;

    let features: Option<JsonValue> = sqlx::query_scalar(
        r#"
        SELECT to_jsonb(sf.*) FROM session_features sf
        WHERE sf.project_id = $1 AND sf.session_id = $2
        "#,
    )
    .bind(project_id)
    .bind(session_id)
    .fetch_optional(&state.pool)
    .await?;

    let bucket = if let Some(u) = &understanding {
        sqlx::query_as::<_, BucketRow>(
            r#"
            SELECT bucket_fingerprint, bucket_label, intent_label, outcome,
                   device_class, network_quality,
                   sample_size, avg_value_score, avg_friction_score,
                   representative_session_id,
                   llm_narrative, llm_hypothesis, llm_recommended_fix,
                   llm_model, llm_generated_at,
                   first_seen_at, last_seen_at
            FROM session_buckets
            WHERE project_id = $1 AND bucket_fingerprint = $2
            "#,
        )
        .bind(project_id)
        .bind(&u.bucket_fingerprint)
        .fetch_optional(&state.pool)
        .await?
    } else {
        None
    };

    Ok(Json(SessionIntelligence {
        understanding,
        features,
        bucket,
    }))
}

// ══════════════════════════════════════════════════════════════════════
// Overview / aggregates
// ══════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct IntentCount {
    pub intent_label: String,
    pub outcome: String,
    pub count: i64,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct FrictionTagCount {
    pub tag: String,
    pub count: i64,
}

#[derive(Serialize)]
pub struct Overview {
    pub totals: OverviewTotals,
    pub by_intent_outcome: Vec<IntentCount>,
    pub top_friction_tags: Vec<FrictionTagCount>,
    pub bucket_count: i64,
    pub llm_covered_bucket_count: i64,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct OverviewTotals {
    pub sessions_classified: i64,
    pub unique_buckets: i64,
    pub avg_friction_score: Option<f32>,
    pub avg_value_score: Option<f32>,
}

async fn get_overview(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
) -> Result<Json<Overview>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let totals: OverviewTotals = sqlx::query_as(
        r#"
        SELECT COUNT(*)::bigint AS sessions_classified,
               COUNT(DISTINCT bucket_fingerprint)::bigint AS unique_buckets,
               AVG(friction_score)::real AS avg_friction_score,
               AVG(value_score)::real AS avg_value_score
        FROM session_understandings
        WHERE project_id = $1
        "#,
    )
    .bind(project_id)
    .fetch_one(&state.pool)
    .await?;

    let by_intent_outcome = sqlx::query_as::<_, IntentCount>(
        r#"
        SELECT intent_label, outcome, COUNT(*)::bigint AS count
        FROM session_understandings
        WHERE project_id = $1
        GROUP BY intent_label, outcome
        ORDER BY count DESC
        LIMIT 30
        "#,
    )
    .bind(project_id)
    .fetch_all(&state.pool)
    .await?;

    let top_friction_tags = sqlx::query_as::<_, FrictionTagCount>(
        r#"
        SELECT tag, COUNT(*)::bigint AS count
        FROM (
            SELECT UNNEST(friction_tags) AS tag
            FROM session_understandings
            WHERE project_id = $1
        ) t
        GROUP BY tag
        ORDER BY count DESC
        LIMIT 20
        "#,
    )
    .bind(project_id)
    .fetch_all(&state.pool)
    .await?;

    let bucket_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::bigint FROM session_buckets WHERE project_id = $1",
    )
    .bind(project_id)
    .fetch_one(&state.pool)
    .await?;

    let llm_covered_bucket_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::bigint FROM session_buckets
         WHERE project_id = $1 AND llm_narrative IS NOT NULL",
    )
    .bind(project_id)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(Overview {
        totals,
        by_intent_outcome,
        top_friction_tags,
        bucket_count,
        llm_covered_bucket_count,
    }))
}

// ══════════════════════════════════════════════════════════════════════
// Intent config read/write
// ══════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct IntentConfigRow {
    pub project_id: Uuid,
    pub rules: JsonValue,
    pub success_url_patterns: JsonValue,
    pub error_url_patterns: JsonValue,
    pub default_weight: f32,
    pub updated_at: chrono::DateTime<chrono::Utc>,
}

async fn get_config(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
) -> Result<Json<IntentConfigRow>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let row = sqlx::query_as::<_, IntentConfigRow>(
        r#"
        SELECT project_id, rules, success_url_patterns, error_url_patterns,
               default_weight, updated_at
        FROM project_intent_configs
        WHERE project_id = $1
        "#,
    )
    .bind(project_id)
    .fetch_optional(&state.pool)
    .await?
    .unwrap_or(IntentConfigRow {
        project_id,
        rules: serde_json::json!([]),
        success_url_patterns: serde_json::json!([]),
        error_url_patterns: serde_json::json!([]),
        default_weight: 0.0,
        updated_at: chrono::Utc::now(),
    });

    Ok(Json(row))
}

#[derive(Debug, Deserialize)]
pub struct ConfigUpdate {
    pub rules: Option<JsonValue>,
    pub success_url_patterns: Option<JsonValue>,
    pub error_url_patterns: Option<JsonValue>,
    pub default_weight: Option<f32>,
}

async fn set_config(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Json(body): Json<ConfigUpdate>,
) -> Result<Json<IntentConfigRow>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let rules = body.rules.unwrap_or_else(|| serde_json::json!([]));
    let success = body
        .success_url_patterns
        .unwrap_or_else(|| serde_json::json!([]));
    let error = body
        .error_url_patterns
        .unwrap_or_else(|| serde_json::json!([]));
    let weight = body.default_weight.unwrap_or(0.0);

    let row = sqlx::query_as::<_, IntentConfigRow>(
        r#"
        INSERT INTO project_intent_configs
            (project_id, rules, success_url_patterns, error_url_patterns, default_weight, updated_at)
        VALUES ($1, $2, $3, $4, $5, NOW())
        ON CONFLICT (project_id) DO UPDATE SET
            rules = EXCLUDED.rules,
            success_url_patterns = EXCLUDED.success_url_patterns,
            error_url_patterns = EXCLUDED.error_url_patterns,
            default_weight = EXCLUDED.default_weight,
            updated_at = NOW()
        RETURNING project_id, rules, success_url_patterns, error_url_patterns,
                  default_weight, updated_at
        "#,
    )
    .bind(project_id)
    .bind(&rules)
    .bind(&success)
    .bind(&error)
    .bind(weight)
    .fetch_one(&state.pool)
    .await?;

    Ok(Json(row))
}

// ══════════════════════════════════════════════════════════════════════
// Bucket narrative regenerate
// ══════════════════════════════════════════════════════════════════════

#[derive(Serialize)]
pub struct RegenerateResponse {
    pub bucket_fingerprint: String,
    pub llm_enabled: bool,
    pub status: String,
    pub llm_narrative: Option<String>,
    pub llm_hypothesis: Option<String>,
    pub llm_recommended_fix: Option<String>,
}

async fn regenerate_bucket(
    State(state): State<AppState>,
    auth: AuthUser,
    Path((project_id, fingerprint)): Path<(Uuid, String)>,
) -> Result<Json<RegenerateResponse>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    if !state.llm.enabled() {
        return Err(AppError::BadRequest(
            "LLM backend is not configured — set DEEPSEEK_API_KEY or OPENAI_API_KEY on the server"
                .to_string(),
        ));
    }

    // Find the bucket's representative session.
    let representative: Option<Uuid> = sqlx::query_scalar(
        "SELECT representative_session_id
         FROM session_buckets
         WHERE project_id = $1 AND bucket_fingerprint = $2",
    )
    .bind(project_id)
    .bind(&fingerprint)
    .fetch_optional(&state.pool)
    .await?
    .flatten();

    let session_id = representative.ok_or_else(|| {
        AppError::NotFound("bucket has no representative session to replay".to_string())
    })?;

    regenerate_bucket_narrative(
        &state.pool,
        &state.storage,
        &state.llm,
        project_id,
        session_id,
    )
    .await?;

    // Reload the fresh narrative fields.
    let row: Option<(Option<String>, Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT llm_narrative, llm_hypothesis, llm_recommended_fix
         FROM session_buckets
         WHERE project_id = $1 AND bucket_fingerprint = $2",
    )
    .bind(project_id)
    .bind(&fingerprint)
    .fetch_optional(&state.pool)
    .await?;

    let (narrative, hypothesis, fix) = row.unwrap_or((None, None, None));

    Ok(Json(RegenerateResponse {
        bucket_fingerprint: fingerprint,
        llm_enabled: true,
        status: if narrative.is_some() { "ready" } else { "pending" }.to_string(),
        llm_narrative: narrative,
        llm_hypothesis: hypothesis,
        llm_recommended_fix: fix,
    }))
}

// ══════════════════════════════════════════════════════════════════════
// Reclassify — reprocess all sessions with current rules
// ══════════════════════════════════════════════════════════════════════

async fn reclassify_all(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
) -> Result<Json<serde_json::Value>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    // Reset understanding_status → worker picks them up again on next tick.
    let result = sqlx::query(
        "UPDATE sessions SET understanding_status = NULL, understanding_at = NULL
         WHERE project_id = $1 AND understanding_status IS NOT NULL",
    )
    .bind(project_id)
    .execute(&state.pool)
    .await?;

    // Clear bucket aggregates so they rebuild from fresh classifications.
    sqlx::query("DELETE FROM session_buckets WHERE project_id = $1")
        .bind(project_id)
        .execute(&state.pool)
        .await?;

    Ok(Json(serde_json::json!({
        "reset": result.rows_affected(),
        "message": "Sessions queued for reclassification. Worker will process them over the next few minutes."
    })))
}

// ══════════════════════════════════════════════════════════════════════
// Page intelligence — per-page intent + outcome + friction
// ══════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct PageIntelligenceRow {
    pub template: String,
    pub page_type: String,
    pub inferred_intent: String,
    pub total_visits: i64,
    pub unique_sessions: i64,
    pub entry_count: i64,
    pub exit_count: i64,
    pub exit_success_count: i64,
    pub exit_failure_count: i64,
    pub avg_dwell_ms: i64,
    pub avg_clicks: f32,
    pub avg_inputs: f32,
    pub form_submit_rate: f32,
    pub error_rate: f32,
    pub rage_rate: f32,
    pub api_error_rate: f32,
    pub success_rate: f32,
    pub friction_score: f32,
    pub impact_score: f32,
    pub friction_signals: JsonValue,
    pub common_input_fields: Vec<String>,
    pub common_api_endpoints: Vec<String>,
    pub common_click_targets: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct PageListParams {
    pub sort: Option<String>, // impact | friction | visits | success
    #[serde(default = "default_page_limit")]
    pub limit: i64,
}
fn default_page_limit() -> i64 {
    50
}

async fn list_pages(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<PageListParams>,
) -> Result<Json<Vec<PageIntelligenceRow>>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let order = match params.sort.as_deref() {
        Some("friction") => "friction_score DESC, total_visits DESC",
        Some("visits") => "total_visits DESC",
        Some("success") => "success_rate DESC, total_visits DESC",
        _ => "impact_score DESC, total_visits DESC",
    };
    let limit = params.limit.clamp(1, 200);

    let sql = format!(
        r#"SELECT template, page_type, inferred_intent,
                  total_visits, unique_sessions, entry_count, exit_count,
                  exit_success_count, exit_failure_count,
                  avg_dwell_ms, avg_clicks, avg_inputs, form_submit_rate,
                  error_rate, rage_rate, api_error_rate,
                  success_rate, friction_score, impact_score, friction_signals,
                  common_input_fields, common_api_endpoints, common_click_targets
           FROM page_profiles
           WHERE project_id = $1
           ORDER BY {order}
           LIMIT $2"#
    );

    let rows = sqlx::query_as::<_, PageIntelligenceRow>(&sql)
        .bind(project_id)
        .bind(limit)
        .fetch_all(&state.pool)
        .await?;

    Ok(Json(rows))
}

// ══════════════════════════════════════════════════════════════════════
// Discovered flows — auto-detected from session traffic
// ══════════════════════════════════════════════════════════════════════

#[derive(Serialize, sqlx::FromRow)]
pub struct DiscoveredIntentRow {
    pub id: Uuid,
    pub name: String,
    pub entry_templates: Vec<String>,
    pub steps: Vec<String>,
    pub terminal_templates: Vec<String>,
    pub choke_templates: Vec<String>,
    pub volume_weekly: i64,
    pub conversion_rate: f32,
    pub avg_steps: i32,
    pub dropoff_rates: JsonValue,
    pub status: String,
    pub discovered_at: chrono::DateTime<chrono::Utc>,
    pub approved_at: Option<chrono::DateTime<chrono::Utc>>,
}

async fn list_discovered_flows(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
) -> Result<Json<Vec<DiscoveredIntentRow>>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    let rows = sqlx::query_as::<_, DiscoveredIntentRow>(
        r#"SELECT id, name, entry_templates, steps, terminal_templates,
                  choke_templates, volume_weekly, conversion_rate, avg_steps,
                  dropoff_rates, status, discovered_at, approved_at
           FROM discovered_intents
           WHERE project_id = $1
           ORDER BY volume_weekly DESC"#,
    )
    .bind(project_id)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(rows))
}

#[derive(Deserialize)]
pub struct FlowAction {
    pub action: String, // "approve" | "dismiss"
}

async fn update_flow_status(
    State(state): State<AppState>,
    auth: AuthUser,
    Path((project_id, flow_id)): Path<(Uuid, Uuid)>,
    Json(body): Json<FlowAction>,
) -> Result<Json<serde_json::Value>, AppError> {
    project::find_by_id(&state.pool, project_id, auth.user_id).await?;

    match body.action.as_str() {
        "approve" => {
            // Set status to approved and copy into project_intent_configs as a real rule.
            let flow = sqlx::query_as::<_, (String, Vec<String>, Vec<String>)>(
                r#"UPDATE discovered_intents
                   SET status = 'approved', approved_at = NOW()
                   WHERE id = $1 AND project_id = $2
                   RETURNING name, entry_templates, terminal_templates"#,
            )
            .bind(flow_id)
            .bind(project_id)
            .fetch_optional(&state.pool)
            .await?
            .ok_or_else(|| AppError::NotFound("flow not found".to_string()))?;

            // Add to project_intent_configs as a real IntentRule.
            let new_rule = serde_json::json!({
                "name": flow.0,
                "url_patterns": flow.1,
                "completion_url_patterns": flow.2,
                "weight": 0.5
            });

            sqlx::query(
                r#"INSERT INTO project_intent_configs (project_id, rules, updated_at)
                   VALUES ($1, jsonb_build_array($2::jsonb), NOW())
                   ON CONFLICT (project_id) DO UPDATE SET
                     rules = project_intent_configs.rules || $2::jsonb,
                     updated_at = NOW()"#,
            )
            .bind(project_id)
            .bind(&new_rule)
            .execute(&state.pool)
            .await?;

            Ok(Json(serde_json::json!({
                "status": "approved",
                "message": format!("Flow '{}' approved and added to intent rules", flow.0)
            })))
        }
        "dismiss" => {
            sqlx::query(
                "UPDATE discovered_intents SET status = 'dismissed' WHERE id = $1 AND project_id = $2",
            )
            .bind(flow_id)
            .bind(project_id)
            .execute(&state.pool)
            .await?;

            Ok(Json(serde_json::json!({ "status": "dismissed" })))
        }
        _ => Err(AppError::BadRequest(
            "action must be 'approve' or 'dismiss'".to_string(),
        )),
    }
}

// ══════════════════════════════════════════════════════════════════════
// PDF report download
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Deserialize)]
pub struct ReportParams {
    #[serde(default = "default_report_days")]
    pub days: i32,
}

fn default_report_days() -> i32 {
    30
}

async fn download_report(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(project_id): Path<Uuid>,
    Query(params): Query<ReportParams>,
) -> Result<impl IntoResponse, AppError> {
    let proj = project::find_by_id(&state.pool, project_id, auth.user_id).await?;
    let days = params.days.clamp(1, 365);

    let pdf_bytes = generate_pdf_report(&state.pool, project_id, &proj.name, days).await?;

    // Filename: galacha-{project-slug}-{period}-{date}.pdf
    let slug: String = proj
        .name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect::<String>()
        .trim_matches('-')
        .to_string();
    let stamp = chrono::Utc::now().format("%Y-%m-%d");
    let filename = format!("galacha-{slug}-{days}d-{stamp}.pdf");

    let mut headers = HeaderMap::new();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/pdf"));
    headers.insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
            .unwrap_or_else(|_| HeaderValue::from_static("attachment")),
    );
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, max-age=0"),
    );

    Ok((StatusCode::OK, headers, pdf_bytes))
}

// ══════════════════════════════════════════════════════════════════════
// Router
// ══════════════════════════════════════════════════════════════════════

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/v1/projects/{project_id}/intelligence/overview",
            get(get_overview),
        )
        .route(
            "/api/v1/projects/{project_id}/intelligence/understandings",
            get(list_understandings),
        )
        .route(
            "/api/v1/projects/{project_id}/intelligence/buckets",
            get(list_buckets),
        )
        .route(
            "/api/v1/projects/{project_id}/intelligence/buckets/{fingerprint}",
            get(get_bucket),
        )
        .route(
            "/api/v1/projects/{project_id}/intelligence/buckets/{fingerprint}/regenerate",
            post(regenerate_bucket),
        )
        .route(
            "/api/v1/projects/{project_id}/intelligence/report.pdf",
            get(download_report),
        )
        .route(
            "/api/v1/projects/{project_id}/intelligence/reclassify",
            post(reclassify_all),
        )
        .route(
            "/api/v1/projects/{project_id}/intelligence/flows",
            get(list_discovered_flows),
        )
        .route(
            "/api/v1/projects/{project_id}/intelligence/pages",
            get(list_pages),
        )
        .route(
            "/api/v1/projects/{project_id}/intelligence/flows/{flow_id}",
            post(update_flow_status),
        )
        .route(
            "/api/v1/projects/{project_id}/intelligence/sessions/{session_id}",
            get(get_session_intelligence),
        )
        .route(
            "/api/v1/projects/{project_id}/intelligence/config",
            get(get_config).post(set_config),
        )
}
