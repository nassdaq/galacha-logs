//! Database persistence for the intelligence pipeline.
//!
//! Three writes per session:
//!   1. `session_features`         — upsert, one row per session
//!   2. `session_understandings`   — upsert, one row per session
//!   3. `session_buckets`          — upsert, running aggregate per bucket_fingerprint

use serde_json::Value as JsonValue;
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

use super::classify::{IntentConfig, IntentKind, SessionUnderstanding};
use super::features::SessionFeatures;

// ══════════════════════════════════════════════════════════════════════
// Intent config loader
// ══════════════════════════════════════════════════════════════════════

pub async fn load_intent_config(pool: &PgPool, project_id: Uuid) -> Result<IntentConfig, AppError> {
    let row: Option<(JsonValue, JsonValue, JsonValue, f32)> = sqlx::query_as(
        "SELECT rules, success_url_patterns, error_url_patterns, default_weight
         FROM project_intent_configs WHERE project_id = $1",
    )
    .bind(project_id)
    .fetch_optional(pool)
    .await?;

    let Some((rules, success, error, weight)) = row else {
        return Ok(IntentConfig::default());
    };

    Ok(IntentConfig {
        rules: serde_json::from_value(rules).unwrap_or_default(),
        success_url_patterns: serde_json::from_value(success).unwrap_or_default(),
        error_url_patterns: serde_json::from_value(error).unwrap_or_default(),
        default_weight: weight,
    })
}

// ══════════════════════════════════════════════════════════════════════
// Features upsert
// ══════════════════════════════════════════════════════════════════════

pub async fn persist_features(
    pool: &PgPool,
    session_id: Uuid,
    project_id: Uuid,
    f: &SessionFeatures,
) -> Result<(), AppError> {
    let top_duplicate_paths = serde_json::to_value(&f.top_duplicate_paths)
        .unwrap_or_else(|_| serde_json::json!([]));

    sqlx::query(
        r#"
        INSERT INTO session_features (
            session_id, project_id,
            duration_ms, active_duration_ms, idle_gap_count, max_idle_ms,
            first_interaction_ms, time_to_first_api_ms,
            pageview_count, unique_urls, url_path, entry_url, exit_url, path_templates,
            click_count, input_count, scroll_count, rage_click_count,
            visibility_hidden_count, click_targets,
            api_total, api_2xx, api_4xx, api_5xx, api_unknown,
            api_slow_count, api_error_count, api_error_urls, api_slow_urls,
            unique_api_paths, duplicate_api_burst_count, top_duplicate_paths,
            avg_api_dur_ms, max_api_dur_ms,
            js_error_count, console_error_count, console_warn_count,
            device_class, connection_type, timezone, country, language,
            network_quality, has_form_interaction, has_form_submit, has_multi_step_flow,
            ended_with_server_error, ended_with_client_error, ended_with_js_error, ended_with_rage,
            computed_at, extractor_version
        ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19,
            $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36,
            $37, $38, $39, $40, $41, $42, $43, $44, $45, $46, $47, $48, $49, $50, NOW(), 1
        )
        ON CONFLICT (session_id) DO UPDATE SET
            project_id                = EXCLUDED.project_id,
            duration_ms               = EXCLUDED.duration_ms,
            active_duration_ms        = EXCLUDED.active_duration_ms,
            idle_gap_count            = EXCLUDED.idle_gap_count,
            max_idle_ms               = EXCLUDED.max_idle_ms,
            first_interaction_ms      = EXCLUDED.first_interaction_ms,
            time_to_first_api_ms      = EXCLUDED.time_to_first_api_ms,
            pageview_count            = EXCLUDED.pageview_count,
            unique_urls               = EXCLUDED.unique_urls,
            url_path                  = EXCLUDED.url_path,
            entry_url                 = EXCLUDED.entry_url,
            exit_url                  = EXCLUDED.exit_url,
            path_templates            = EXCLUDED.path_templates,
            click_count               = EXCLUDED.click_count,
            input_count               = EXCLUDED.input_count,
            scroll_count              = EXCLUDED.scroll_count,
            rage_click_count          = EXCLUDED.rage_click_count,
            visibility_hidden_count   = EXCLUDED.visibility_hidden_count,
            click_targets             = EXCLUDED.click_targets,
            api_total                 = EXCLUDED.api_total,
            api_2xx                   = EXCLUDED.api_2xx,
            api_4xx                   = EXCLUDED.api_4xx,
            api_5xx                   = EXCLUDED.api_5xx,
            api_unknown               = EXCLUDED.api_unknown,
            api_slow_count            = EXCLUDED.api_slow_count,
            api_error_count           = EXCLUDED.api_error_count,
            api_error_urls            = EXCLUDED.api_error_urls,
            api_slow_urls             = EXCLUDED.api_slow_urls,
            unique_api_paths          = EXCLUDED.unique_api_paths,
            duplicate_api_burst_count = EXCLUDED.duplicate_api_burst_count,
            top_duplicate_paths       = EXCLUDED.top_duplicate_paths,
            avg_api_dur_ms            = EXCLUDED.avg_api_dur_ms,
            max_api_dur_ms            = EXCLUDED.max_api_dur_ms,
            js_error_count            = EXCLUDED.js_error_count,
            console_error_count       = EXCLUDED.console_error_count,
            console_warn_count        = EXCLUDED.console_warn_count,
            device_class              = EXCLUDED.device_class,
            connection_type           = EXCLUDED.connection_type,
            timezone                  = EXCLUDED.timezone,
            country                   = EXCLUDED.country,
            language                  = EXCLUDED.language,
            network_quality           = EXCLUDED.network_quality,
            has_form_interaction      = EXCLUDED.has_form_interaction,
            has_form_submit           = EXCLUDED.has_form_submit,
            has_multi_step_flow       = EXCLUDED.has_multi_step_flow,
            ended_with_server_error   = EXCLUDED.ended_with_server_error,
            ended_with_client_error   = EXCLUDED.ended_with_client_error,
            ended_with_js_error       = EXCLUDED.ended_with_js_error,
            ended_with_rage           = EXCLUDED.ended_with_rage,
            computed_at               = NOW(),
            extractor_version         = session_features.extractor_version + 1
        "#,
    )
    .bind(session_id)                                        // $1
    .bind(project_id)                                        // $2
    .bind(f.duration_ms)                                     // $3
    .bind(f.active_duration_ms)                              // $4
    .bind(f.idle_gap_count as i32)                           // $5
    .bind(f.max_idle_ms)                                     // $6
    .bind(f.first_interaction_ms)                            // $7
    .bind(f.time_to_first_api_ms)                            // $8
    .bind(f.pageview_count as i32)                           // $9
    .bind(f.unique_urls as i32)                              // $10
    .bind(&f.url_path)                                       // $11
    .bind(f.entry_url.as_deref())                            // $12
    .bind(f.exit_url.as_deref())                             // $13
    .bind(&f.path_templates)                                 // $14
    .bind(f.click_count as i32)                              // $15
    .bind(f.input_count as i32)                              // $16
    .bind(f.scroll_count as i32)                             // $17
    .bind(f.rage_click_count as i32)                         // $18
    .bind(f.visibility_hidden_count as i32)                  // $19
    .bind(&f.click_targets)                                  // $20
    .bind(f.api_total as i32)                                // $21
    .bind(f.api_2xx as i32)                                  // $22
    .bind(f.api_4xx as i32)                                  // $23
    .bind(f.api_5xx as i32)                                  // $24
    .bind(f.api_unknown as i32)                              // $25
    .bind(f.api_slow_count as i32)                           // $26
    .bind(f.api_error_count as i32)                          // $27
    .bind(&f.api_error_urls)                                 // $28
    .bind(&f.api_slow_urls)                                  // $29
    .bind(f.unique_api_paths as i32)                         // $30
    .bind(f.duplicate_api_burst_count as i32)                // $31
    .bind(&top_duplicate_paths)                              // $32
    .bind(f.avg_api_dur_ms)                                  // $33
    .bind(f.max_api_dur_ms)                                  // $34
    .bind(f.js_error_count as i32)                           // $35
    .bind(f.console_error_count as i32)                      // $36
    .bind(f.console_warn_count as i32)                       // $37
    .bind(&f.device_class)                                   // $38
    .bind(f.connection_type.as_deref())                      // $39
    .bind(f.timezone.as_deref())                             // $40
    .bind(f.country.as_deref())                              // $41
    .bind(f.language.as_deref())                             // $42
    .bind(&f.network_quality)                                // $43
    .bind(f.has_form_interaction)                            // $44
    .bind(f.has_form_submit)                                 // $45
    .bind(f.has_multi_step_flow)                             // $46
    .bind(f.ended_with_server_error)                         // $47
    .bind(f.ended_with_client_error)                         // $48
    .bind(f.ended_with_js_error)                             // $49
    .bind(f.ended_with_rage)                                 // $50
    .execute(pool)
    .await?;

    Ok(())
}

// ══════════════════════════════════════════════════════════════════════
// Understanding upsert
// ══════════════════════════════════════════════════════════════════════

pub async fn persist_understanding(
    pool: &PgPool,
    session_id: Uuid,
    project_id: Uuid,
    u: &SessionUnderstanding,
) -> Result<(), AppError> {
    let intent_kind = match u.intent_kind {
        IntentKind::Configured => "configured",
        IntentKind::Generic => "generic",
        IntentKind::Unknown => "unknown",
    };
    let outcome = serde_json::to_value(&u.outcome)
        .ok()
        .and_then(|v| v.as_str().map(String::from))
        .unwrap_or_else(|| "unknown".to_string());
    let journey_stage = serde_json::to_value(&u.journey_stage)
        .ok()
        .and_then(|v| v.as_str().map(String::from))
        .unwrap_or_else(|| "unknown".to_string());

    sqlx::query(
        r#"
        INSERT INTO session_understandings (
            session_id, project_id, intent_label, intent_kind, outcome, journey_stage,
            friction_tags, value_score, friction_score,
            bucket_fingerprint, bucket_label, narrative, matched_rules
        ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
        )
        ON CONFLICT (session_id) DO UPDATE SET
            project_id         = EXCLUDED.project_id,
            intent_label       = EXCLUDED.intent_label,
            intent_kind        = EXCLUDED.intent_kind,
            outcome            = EXCLUDED.outcome,
            journey_stage      = EXCLUDED.journey_stage,
            friction_tags      = EXCLUDED.friction_tags,
            value_score        = EXCLUDED.value_score,
            friction_score     = EXCLUDED.friction_score,
            bucket_fingerprint = EXCLUDED.bucket_fingerprint,
            bucket_label       = EXCLUDED.bucket_label,
            narrative          = EXCLUDED.narrative,
            matched_rules      = EXCLUDED.matched_rules,
            computed_at        = NOW(),
            classifier_version = session_understandings.classifier_version + 1
        "#,
    )
    .bind(session_id)
    .bind(project_id)
    .bind(&u.intent_label)
    .bind(intent_kind)
    .bind(&outcome)
    .bind(&journey_stage)
    .bind(&u.friction_tags)
    .bind(u.value_score)
    .bind(u.friction_score)
    .bind(&u.bucket_fingerprint)
    .bind(&u.bucket_label)
    .bind(&u.narrative)
    .bind(&u.matched_rules)
    .execute(pool)
    .await?;

    Ok(())
}

// ══════════════════════════════════════════════════════════════════════
// Bucket aggregate upsert
// ══════════════════════════════════════════════════════════════════════

pub async fn upsert_bucket(
    pool: &PgPool,
    project_id: Uuid,
    session_id: Uuid,
    u: &SessionUnderstanding,
    device_class: &str,
    network_quality: &str,
) -> Result<(), AppError> {
    let outcome = serde_json::to_value(&u.outcome)
        .ok()
        .and_then(|v| v.as_str().map(String::from))
        .unwrap_or_else(|| "unknown".to_string());

    sqlx::query(
        r#"
        INSERT INTO session_buckets (
            project_id, bucket_fingerprint, intent_label, outcome,
            device_class, network_quality, bucket_label,
            sample_size, representative_session_id,
            total_value_score, total_friction_score,
            avg_value_score, avg_friction_score,
            first_seen_at, last_seen_at
        ) VALUES (
            $1, $2, $3, $4, $5, $6, $7, 1, $8, $9, $10, $9, $10, NOW(), NOW()
        )
        ON CONFLICT (project_id, bucket_fingerprint) DO UPDATE SET
            sample_size          = session_buckets.sample_size + 1,
            total_value_score    = session_buckets.total_value_score + EXCLUDED.total_value_score,
            total_friction_score = session_buckets.total_friction_score + EXCLUDED.total_friction_score,
            avg_value_score      = (session_buckets.total_value_score + EXCLUDED.total_value_score)
                                    / (session_buckets.sample_size + 1)::real,
            avg_friction_score   = (session_buckets.total_friction_score + EXCLUDED.total_friction_score)
                                    / (session_buckets.sample_size + 1)::real,
            last_seen_at         = NOW(),
            -- keep the first representative we saw; LLM narrative is keyed to it
            representative_session_id = COALESCE(
                session_buckets.representative_session_id,
                EXCLUDED.representative_session_id
            )
        "#,
    )
    .bind(project_id)
    .bind(&u.bucket_fingerprint)
    .bind(&u.intent_label)
    .bind(&outcome)
    .bind(device_class)
    .bind(network_quality)
    .bind(&u.bucket_label)
    .bind(session_id)
    .bind(u.value_score as f64)
    .bind(u.friction_score as f64)
    .execute(pool)
    .await?;

    Ok(())
}

// ══════════════════════════════════════════════════════════════════════
// Pipeline state
// ══════════════════════════════════════════════════════════════════════

pub async fn mark_status(pool: &PgPool, session_id: Uuid, status: &str) -> Result<(), AppError> {
    sqlx::query(
        "UPDATE sessions SET understanding_status = $2, understanding_at = NOW() WHERE id = $1",
    )
    .bind(session_id)
    .bind(status)
    .execute(pool)
    .await?;
    Ok(())
}
