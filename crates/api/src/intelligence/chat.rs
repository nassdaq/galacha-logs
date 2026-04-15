//! Super Galacha — in-dashboard AI assistant.
//!
//! Takes a chat message history + a page context hint from the frontend,
//! hydrates the relevant slice of the project's data (buckets, analytics,
//! session understanding, etc.), stuffs it into a system prompt, and asks
//! the LLM for a reply.
//!
//! v1 design choices:
//!   * no streaming — full response returned in one call
//!   * no server-side chat history — client keeps it per tab
//!   * context routing is rule-based on the `page` hint, not LLM tool-calling
//!   * response is plain text, not JSON — rendered as markdown client-side
//!
//! Keep token budget low: every context section is capped to keep the
//! prompt well under 4K tokens so chat remains cheap on DeepSeek (<$0.001
//! per message at typical usage).

use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

use super::llm::{ChatTurn, LlmBackend};

// ══════════════════════════════════════════════════════════════════════
// Request / response types
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Clone, Deserialize)]
pub struct ChatRequest {
    pub messages: Vec<ChatMessage>,
    pub context: Option<ChatContext>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ChatMessage {
    pub role: String, // "user" | "assistant"
    pub content: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ChatContext {
    /// One of: "intelligence" | "analytics" | "bucket" | "session" | "project" | "sessions_list"
    pub page: Option<String>,
    pub session_id: Option<Uuid>,
    pub bucket_fingerprint: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ChatResponseBody {
    pub reply: String,
    pub model: String,
    pub tokens_in: Option<i32>,
    pub tokens_out: Option<i32>,
    pub context_summary: String,
}

// ══════════════════════════════════════════════════════════════════════
// Entry point
// ══════════════════════════════════════════════════════════════════════

pub async fn handle_chat(
    pool: &PgPool,
    llm: &LlmBackend,
    project_id: Uuid,
    project_name: Option<&str>,
    req: ChatRequest,
) -> Result<ChatResponseBody, AppError> {
    let client = match llm {
        LlmBackend::None => {
            return Err(AppError::BadRequest(
                "Super Galacha is not configured — set DEEPSEEK_API_KEY or OPENAI_API_KEY on the server"
                    .to_string(),
            ));
        }
        LlmBackend::Http(c) => c.clone(),
    };

    // Guardrails on input.
    if req.messages.is_empty() {
        return Err(AppError::BadRequest("empty messages".to_string()));
    }
    if req.messages.len() > 40 {
        return Err(AppError::BadRequest(
            "chat history too long — trim to the last 20 turns".to_string(),
        ));
    }
    let last_user = req
        .messages
        .iter()
        .rev()
        .find(|m| m.role == "user")
        .ok_or_else(|| AppError::BadRequest("no user message in history".to_string()))?;
    if last_user.content.trim().is_empty() {
        return Err(AppError::BadRequest("user message is empty".to_string()));
    }
    if last_user.content.len() > 4000 {
        return Err(AppError::BadRequest(
            "user message too long (max 4000 chars)".to_string(),
        ));
    }

    // Hydrate context from DB based on the page hint.
    let ctx = req.context.unwrap_or_default();
    let (context_blob, context_summary) =
        hydrate_context(pool, project_id, project_name, &ctx).await;

    let system_prompt = build_system_prompt(&context_blob);

    // Build message list: [system, ...history]
    let mut turns: Vec<ChatTurn> = Vec::with_capacity(req.messages.len() + 1);
    turns.push(ChatTurn {
        role: "system",
        content: system_prompt,
    });
    for m in &req.messages {
        let role = match m.role.as_str() {
            "user" => "user",
            "assistant" => "assistant",
            _ => continue,
        };
        turns.push(ChatTurn {
            role,
            content: m.content.clone(),
        });
    }

    let result = client.chat_text(turns, 700).await?;

    Ok(ChatResponseBody {
        reply: result.content,
        model: result.model,
        tokens_in: result.tokens_in,
        tokens_out: result.tokens_out,
        context_summary,
    })
}

// ══════════════════════════════════════════════════════════════════════
// System prompt
// ══════════════════════════════════════════════════════════════════════

fn build_system_prompt(context_blob: &str) -> String {
    format!(
        r#"You are **Super Galacha**, the AI analyst embedded inside Galacha Logs — a session replay and product analytics platform for web and mobile apps (strong presence in African markets).

Your job: help the user understand their users' behavior, diagnose friction, spot failure patterns, and recommend concrete fixes.

Rules:
- Answer strictly from the CONTEXT block below unless the user asks a general Galacha / session-replay concept question.
- Never invent numbers, URLs, user IDs, or error codes — they must appear in the context.
- Be concise. Short paragraphs or bullet lists. No preamble like "Sure!" or "Let me explain".
- When asked "what should I do?" give 1–3 concrete actions, each one sentence.
- Do NOT assume a business domain (payment / pharmacy / edtech / etc.) unless the context already names it.
- If the context is empty or the user asks for data the context doesn't contain, say so briefly and suggest what page they should open to bring in the right data.
- Markdown is OK (bold, lists, inline code). No HTML.

**Citations — very important:**
When you refer to a specific bucket or session from the context, cite it inline using these exact markers so the UI can turn them into clickable links:
- buckets: `[[bucket:<fingerprint>]]` — use the FULL fingerprint string from the context.
- sessions: `[[session:<uuid>]]` — use the FULL session UUID (all 36 characters including dashes).

Rules for citations:
- Cite a bucket the first time you mention it.
- When you name a specific session (e.g. "a 5-hour idle session", "the one user who rage-clicked"), ALWAYS cite it — include `[[session:<full-uuid>]]` right after your description. This is how the user jumps to the replay.
- Each bucket in the context may include a `representative_session` field — cite that session when discussing the bucket's behaviour, so the reader can watch the representative recording.
- NEVER invent a fingerprint or UUID. Only use values that appear verbatim in the CONTEXT block.
- Don't pad your reply with citations — once per referenced item is enough.

CONTEXT:
{context_blob}
"#
    )
}

// ══════════════════════════════════════════════════════════════════════
// Context hydration
// ══════════════════════════════════════════════════════════════════════

async fn hydrate_context(
    pool: &PgPool,
    project_id: Uuid,
    project_name: Option<&str>,
    ctx: &ChatContext,
) -> (String, String) {
    let mut blob = String::with_capacity(2048);

    // ── Project header ──
    blob.push_str("## Project\n");
    if let Some(name) = project_name {
        blob.push_str(&format!("- name: {name}\n"));
    }
    blob.push_str(&format!("- id: {project_id}\n\n"));

    let page = ctx.page.as_deref().unwrap_or("overview");
    let mut sources: Vec<String> = Vec::new();

    match page {
        "bucket" if ctx.bucket_fingerprint.is_some() => {
            let fp = ctx.bucket_fingerprint.as_deref().unwrap();
            sources.push("Bucket details".to_string());
            sources.push("AI narrative".to_string());
            sources.push("Sample sessions".to_string());
            push_bucket_context(pool, project_id, fp, &mut blob).await;
        }
        "session" if ctx.session_id.is_some() => {
            let sid = ctx.session_id.unwrap();
            sources.push("Session understanding".to_string());
            sources.push("Feature vector".to_string());
            sources.push("URL trail".to_string());
            push_session_context(pool, project_id, sid, &mut blob).await;
        }
        "analytics" => {
            sources.push("30-day totals".to_string());
            sources.push("Top countries".to_string());
            sources.push("Device mix".to_string());
            sources.push("Top pages".to_string());
            sources.push("Intelligence overview".to_string());
            push_analytics_context(pool, project_id, &mut blob).await;
        }
        "intelligence" | "overview" => {
            sources.push("Project totals".to_string());
            sources.push("Top 10 buckets".to_string());
            sources.push("Top friction tags".to_string());
            push_intelligence_context(pool, project_id, &mut blob).await;
        }
        _ => {
            sources.push("Project totals".to_string());
            sources.push("Top buckets".to_string());
            push_intelligence_context(pool, project_id, &mut blob).await;
        }
    }

    (blob, sources.join(" · "))
}

// ── Intelligence overview: totals, top buckets, top friction tags ──
async fn push_intelligence_context(pool: &PgPool, project_id: Uuid, out: &mut String) {
    out.push_str("## Intelligence overview\n");

    // Totals
    if let Ok(Some((sessions_classified, unique_buckets, avg_friction, avg_value))) = sqlx::query_as::<_, (i64, i64, Option<f32>, Option<f32>)>(
        r#"SELECT COUNT(*)::bigint,
                  COUNT(DISTINCT bucket_fingerprint)::bigint,
                  AVG(friction_score)::real,
                  AVG(value_score)::real
           FROM session_understandings WHERE project_id = $1"#,
    )
    .bind(project_id)
    .fetch_optional(pool)
    .await
    {
        out.push_str(&format!(
            "- sessions_classified: {sessions_classified}\n- unique_buckets: {unique_buckets}\n- avg_value_score: {}\n- avg_friction_score: {}\n\n",
            fmt_opt_f32(avg_value),
            fmt_opt_f32(avg_friction),
        ));
    }

    // Top buckets (by sample size + value). Each row now carries the
    // representative_session_id so the LLM can cite specific sessions
    // inline with [[session:<uuid>]] markers and the UI can deep-link.
    out.push_str("### Top buckets (by size × value)\n");
    if let Ok(rows) = sqlx::query_as::<_, (String, String, String, String, String, i64, f32, f32, Option<String>, Option<String>, Option<Uuid>)>(
        r#"SELECT bucket_fingerprint, bucket_label, intent_label, outcome,
                  device_class, sample_size, avg_value_score, avg_friction_score,
                  llm_narrative, llm_recommended_fix, representative_session_id
           FROM session_buckets
           WHERE project_id = $1
           ORDER BY sample_size DESC, avg_value_score DESC
           LIMIT 10"#,
    )
    .bind(project_id)
    .fetch_all(pool)
    .await
    {
        for r in rows {
            // Full fingerprint so the LLM can cite it verbatim in [[bucket:<fp>]].
            out.push_str(&format!(
                "- `{fp}` · {intent} / {outcome} · {device} · {n} sessions · V={val} F={fri}\n",
                fp = r.0,
                intent = r.2,
                outcome = r.3,
                device = r.4,
                n = r.5,
                val = fmt_score(r.6),
                fri = fmt_score(r.7),
            ));
            if let Some(rep) = r.10 {
                out.push_str(&format!("  representative_session: {rep}\n"));
            }
            if let Some(nar) = r.8 {
                if !nar.is_empty() {
                    out.push_str(&format!("  > {}\n", truncate(&nar, 220)));
                }
            }
            if let Some(fix) = r.9 {
                if !fix.is_empty() {
                    out.push_str(&format!("  → fix: {}\n", truncate(&fix, 200)));
                }
            }
        }
        out.push('\n');
    }

    // Top friction tags
    if let Ok(rows) = sqlx::query_as::<_, (String, i64)>(
        r#"SELECT tag, COUNT(*)::bigint AS count
           FROM (SELECT UNNEST(friction_tags) AS tag
                 FROM session_understandings WHERE project_id = $1) t
           GROUP BY tag ORDER BY count DESC LIMIT 10"#,
    )
    .bind(project_id)
    .fetch_all(pool)
    .await
    {
        if !rows.is_empty() {
            out.push_str("### Top friction tags\n");
            for (tag, count) in rows {
                out.push_str(&format!("- {tag}: {count}\n"));
            }
            out.push('\n');
        }
    }
}

// ── Analytics page: totals + top breakdowns ──
async fn push_analytics_context(pool: &PgPool, project_id: Uuid, out: &mut String) {
    out.push_str("## Analytics (last 30 days)\n");

    // Totals (lightweight) — only what fits in a small block
    if let Ok(Some((sessions, events, unique_visitors, avg_dur_ms, error_rate))) = sqlx::query_as::<_, (i64, i64, i64, Option<i64>, f64)>(
        r#"SELECT COUNT(*)::bigint AS sessions,
                  COALESCE(SUM(total_events), 0)::bigint AS events,
                  COUNT(DISTINCT visitor_id)::bigint AS unique_visitors,
                  AVG(EXTRACT(EPOCH FROM (COALESCE(end_time, start_time) - start_time)) * 1000)::bigint AS avg_dur,
                  COALESCE(
                    (COUNT(*) FILTER (WHERE error_count > 0))::float8 / NULLIF(COUNT(*), 0)::float8,
                    0
                  ) AS error_rate
           FROM sessions
           WHERE project_id = $1 AND created_at > NOW() - INTERVAL '30 days'
             AND (metadata->>'userAgent' IS NOT NULL OR metadata->>'platform' IS NOT NULL)"#,
    )
    .bind(project_id)
    .fetch_optional(pool)
    .await
    {
        out.push_str(&format!(
            "- sessions: {sessions}\n- events: {events}\n- unique_visitors: {unique_visitors}\n- avg_session_duration_ms: {}\n- error_rate: {:.1}%\n\n",
            avg_dur_ms.unwrap_or(0),
            error_rate * 100.0,
        ));
    }

    // Top countries
    if let Ok(rows) = sqlx::query_as::<_, (Option<String>, i64)>(
        r#"SELECT metadata->>'country' AS country, COUNT(*)::bigint AS count
           FROM sessions
           WHERE project_id = $1 AND created_at > NOW() - INTERVAL '30 days'
             AND metadata->>'country' IS NOT NULL
           GROUP BY metadata->>'country' ORDER BY count DESC LIMIT 5"#,
    )
    .bind(project_id)
    .fetch_all(pool)
    .await
    {
        if !rows.is_empty() {
            out.push_str("### Top countries\n");
            for (c, n) in rows {
                out.push_str(&format!("- {}: {n}\n", c.unwrap_or_else(|| "unknown".to_string())));
            }
            out.push('\n');
        }
    }

    // Device mix
    if let Ok(rows) = sqlx::query_as::<_, (String, i64)>(
        r#"SELECT CASE
                    WHEN metadata->>'userAgent' ILIKE '%tablet%' THEN 'Tablet'
                    WHEN metadata->>'userAgent' ILIKE '%mobile%' OR metadata->>'userAgent' ILIKE '%iphone%' OR metadata->>'userAgent' ILIKE '%android%' THEN 'Mobile'
                    ELSE 'Desktop'
                  END AS device, COUNT(*)::bigint AS count
           FROM sessions
           WHERE project_id = $1 AND created_at > NOW() - INTERVAL '30 days'
             AND metadata->>'userAgent' IS NOT NULL
           GROUP BY device ORDER BY count DESC"#,
    )
    .bind(project_id)
    .fetch_all(pool)
    .await
    {
        if !rows.is_empty() {
            out.push_str("### Device mix\n");
            for (d, n) in rows {
                out.push_str(&format!("- {d}: {n}\n"));
            }
            out.push('\n');
        }
    }

    // Top pages
    if let Ok(rows) = sqlx::query_as::<_, (Option<String>, i64)>(
        r#"SELECT metadata->>'url' AS url, COUNT(*)::bigint AS views
           FROM sessions
           WHERE project_id = $1 AND created_at > NOW() - INTERVAL '30 days'
             AND metadata->>'url' IS NOT NULL
           GROUP BY metadata->>'url' ORDER BY views DESC LIMIT 5"#,
    )
    .bind(project_id)
    .fetch_all(pool)
    .await
    {
        if !rows.is_empty() {
            out.push_str("### Top pages\n");
            for (url, n) in rows {
                out.push_str(&format!("- {}: {n}\n", truncate(&url.unwrap_or_default(), 80)));
            }
            out.push('\n');
        }
    }

    // Also append intelligence overview on analytics so it can cross-reference.
    push_intelligence_context(pool, project_id, out).await;
}

// ── Single bucket drilldown ──
async fn push_bucket_context(pool: &PgPool, project_id: Uuid, fingerprint: &str, out: &mut String) {
    out.push_str("## Bucket drilldown\n");
    if let Ok(Some((label, intent, outcome, device, network, size, avg_val, avg_fri, rep, narrative, hypothesis, fix))) = sqlx::query_as::<_, (String, String, String, String, String, i64, f32, f32, Option<Uuid>, Option<String>, Option<String>, Option<String>)>(
        r#"SELECT bucket_label, intent_label, outcome, device_class, network_quality,
                  sample_size, avg_value_score, avg_friction_score,
                  representative_session_id, llm_narrative, llm_hypothesis, llm_recommended_fix
           FROM session_buckets
           WHERE project_id = $1 AND bucket_fingerprint = $2"#,
    )
    .bind(project_id)
    .bind(fingerprint)
    .fetch_optional(pool)
    .await
    {
        out.push_str(&format!(
            "- fingerprint: `{fingerprint}`\n- label: {label}\n- intent: {intent}\n- outcome: {outcome}\n- device: {device}\n- network: {network}\n- sample_size: {size}\n- avg_value_score: {}\n- avg_friction_score: {}\n",
            fmt_score(avg_val),
            fmt_score(avg_fri),
        ));
        if let Some(rs) = rep {
            out.push_str(&format!("- representative_session: {rs}\n"));
        }
        if let Some(n) = narrative {
            out.push_str(&format!("- narrative: {}\n", truncate(&n, 400)));
        }
        if let Some(h) = hypothesis {
            out.push_str(&format!("- hypothesis: {}\n", truncate(&h, 400)));
        }
        if let Some(f) = fix {
            out.push_str(&format!("- recommended_fix: {}\n", truncate(&f, 400)));
        }
        out.push('\n');
    }

    // Sessions in the bucket (compact list). Full UUID so the LLM can cite
    // them inline with [[session:<uuid>]] markers that actually resolve.
    if let Ok(rows) = sqlx::query_as::<_, (Uuid, String, String, f32, f32, Vec<String>, String)>(
        r#"SELECT session_id, intent_label, outcome, value_score, friction_score, friction_tags, narrative
           FROM session_understandings
           WHERE project_id = $1 AND bucket_fingerprint = $2
           ORDER BY computed_at DESC LIMIT 10"#,
    )
    .bind(project_id)
    .bind(fingerprint)
    .fetch_all(pool)
    .await
    {
        if !rows.is_empty() {
            out.push_str("### Sample sessions in this bucket\n");
            for r in rows {
                out.push_str(&format!(
                    "- session_id: {sid} · {intent}/{outcome} · V={val} F={fri} · {tags}\n  > {narrative}\n",
                    sid = r.0,
                    intent = r.1,
                    outcome = r.2,
                    val = fmt_score(r.3),
                    fri = fmt_score(r.4),
                    tags = r.5.join(", "),
                    narrative = truncate(&r.6, 200),
                ));
            }
            out.push('\n');
        }
    }
}

// ── Single session drilldown ──
async fn push_session_context(pool: &PgPool, project_id: Uuid, session_id: Uuid, out: &mut String) {
    out.push_str("## Session drilldown\n");

    if let Ok(Some((intent, kind, outcome, stage, val, fri, tags, narrative, bucket_fp))) = sqlx::query_as::<_, (String, String, String, String, f32, f32, Vec<String>, String, String)>(
        r#"SELECT intent_label, intent_kind, outcome, journey_stage,
                  value_score, friction_score, friction_tags, narrative, bucket_fingerprint
           FROM session_understandings
           WHERE project_id = $1 AND session_id = $2"#,
    )
    .bind(project_id)
    .bind(session_id)
    .fetch_optional(pool)
    .await
    {
        out.push_str(&format!(
            "- session_id: {session_id}\n- intent: {intent} ({kind})\n- outcome: {outcome}\n- journey_stage: {stage}\n- value_score: {}\n- friction_score: {}\n- friction_tags: {}\n- bucket: `{bucket_fp}`\n- narrative: {}\n\n",
            fmt_score(val),
            fmt_score(fri),
            tags.join(", "),
            truncate(&narrative, 400),
        ));
    } else {
        out.push_str(&format!(
            "- session_id: {session_id} (no classifier output yet — it may still be processing)\n\n"
        ));
    }

    // Features subset — only the fields most useful for reasoning.
    // sqlx caps tuple row parsing at 16, so we use a named struct.
    if let Ok(Some(row)) = sqlx::query_as::<_, FeaturesForChat>(
        r#"SELECT duration_ms, pageview_count, click_count, input_count,
                  api_total, api_4xx, api_5xx, api_slow_count,
                  rage_click_count, js_error_count,
                  url_path, top_duplicate_paths, api_error_urls,
                  device_class, network_quality, country, timezone
           FROM session_features
           WHERE project_id = $1 AND session_id = $2"#,
    )
    .bind(project_id)
    .bind(session_id)
    .fetch_optional(pool)
    .await
    {
        out.push_str("### Features\n");
        out.push_str(&format!(
            "- duration_ms: {}\n- pageviews: {}\n- clicks: {}\n- inputs: {}\n- api: total={} 4xx={} 5xx={} slow={}\n- rage_clicks: {}\n- js_errors: {}\n- device: {} / network: {}\n",
            row.duration_ms,
            row.pageview_count,
            row.click_count,
            row.input_count,
            row.api_total,
            row.api_4xx,
            row.api_5xx,
            row.api_slow_count,
            row.rage_click_count,
            row.js_error_count,
            row.device_class,
            row.network_quality,
        ));
        if let Some(c) = row.country { out.push_str(&format!("- country: {c}\n")); }
        if let Some(tz) = row.timezone { out.push_str(&format!("- timezone: {tz}\n")); }
        if !row.url_path.is_empty() {
            out.push_str("- url_path:\n");
            for u in row.url_path.iter().take(15) {
                out.push_str(&format!("  - {}\n", truncate(u, 100)));
            }
        }
        if !row.api_error_urls.is_empty() {
            out.push_str("- api_error_urls:\n");
            for u in row.api_error_urls.iter().take(5) {
                out.push_str(&format!("  - {}\n", truncate(u, 120)));
            }
        }
        if let Some(arr) = row.top_duplicate_paths.as_array() {
            if !arr.is_empty() {
                out.push_str("- top_duplicate_paths:\n");
                for entry in arr.iter().take(5) {
                    if let Some(pair) = entry.as_array() {
                        if pair.len() == 2 {
                            let path = pair[0].as_str().unwrap_or("");
                            let count = pair[1].as_i64().unwrap_or(0);
                            out.push_str(&format!("  - {count}× {}\n", truncate(path, 100)));
                        }
                    }
                }
            }
        }
        out.push('\n');
    }
}

#[derive(sqlx::FromRow)]
struct FeaturesForChat {
    duration_ms: i64,
    pageview_count: i32,
    click_count: i32,
    input_count: i32,
    api_total: i32,
    api_4xx: i32,
    api_5xx: i32,
    api_slow_count: i32,
    rage_click_count: i32,
    js_error_count: i32,
    url_path: Vec<String>,
    top_duplicate_paths: serde_json::Value,
    api_error_urls: Vec<String>,
    device_class: String,
    network_quality: String,
    country: Option<String>,
    timezone: Option<String>,
}

// ══════════════════════════════════════════════════════════════════════
// Helpers
// ══════════════════════════════════════════════════════════════════════

fn fmt_score(n: f32) -> String {
    format!("{:.0}%", n * 100.0)
}

fn fmt_opt_f32(n: Option<f32>) -> String {
    match n {
        Some(v) => format!("{:.0}%", v * 100.0),
        None => "—".to_string(),
    }
}

fn truncate(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max).collect();
        out.push('…');
        out
    }
}
