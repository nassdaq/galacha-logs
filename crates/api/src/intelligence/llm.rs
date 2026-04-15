//! LLM client for bucket narrative generation.
//!
//! DeepSeek + OpenAI expose an identical chat-completions schema, so a
//! single implementation driven by `base_url` + `api_key` + `model` covers
//! both. Swapping providers is one env-var flip.
//!
//! Usage model: called at most once per **bucket**, not per session. A bucket
//! fingerprint groups hundreds or thousands of similar sessions; we ask the
//! LLM to describe the pattern once, cache the output, and reuse it across
//! all matching sessions. At 1M sessions/mo and ~2K buckets this is a few
//! dollars in token spend rather than thousands.
//!
//! All inputs to the LLM are the already-redacted [`SessionTrace`] + feature
//! vector. Raw event data never leaves the server.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

use super::classify::SessionUnderstanding;
use super::features::SessionFeatures;
use super::trace::{SessionTrace, StepKind};

// ══════════════════════════════════════════════════════════════════════
// Backend
// ══════════════════════════════════════════════════════════════════════

#[derive(Clone)]
pub enum LlmBackend {
    None,
    Http(Arc<HttpLlmClient>),
}

impl LlmBackend {
    pub fn from_env() -> Self {
        if let Ok(key) = std::env::var("DEEPSEEK_API_KEY") {
            if !key.is_empty() {
                return Self::Http(Arc::new(HttpLlmClient::deepseek(key)));
            }
        }
        if let Ok(key) = std::env::var("OPENAI_API_KEY") {
            if !key.is_empty() {
                return Self::Http(Arc::new(HttpLlmClient::openai(key)));
            }
        }
        Self::None
    }

    pub fn enabled(&self) -> bool {
        matches!(self, LlmBackend::Http(_))
    }
}

// ══════════════════════════════════════════════════════════════════════
// HTTP client (OpenAI/DeepSeek compatible)
// ══════════════════════════════════════════════════════════════════════

use std::sync::Arc;

pub struct HttpLlmClient {
    http: reqwest::Client,
    base_url: String,
    api_key: String,
    model: String,
    provider: &'static str,
}

impl HttpLlmClient {
    pub fn deepseek(api_key: String) -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(20))
                .build()
                .expect("http client"),
            base_url: "https://api.deepseek.com/v1/chat/completions".to_string(),
            api_key,
            model: "deepseek-chat".to_string(),
            provider: "deepseek-chat",
        }
    }

    pub fn openai(api_key: String) -> Self {
        Self {
            http: reqwest::Client::builder()
                .timeout(Duration::from_secs(20))
                .build()
                .expect("http client"),
            base_url: "https://api.openai.com/v1/chat/completions".to_string(),
            api_key,
            model: "gpt-4o-mini".to_string(),
            provider: "gpt-4o-mini",
        }
    }

    pub fn provider(&self) -> &'static str {
        self.provider
    }

    /// Generic chat completion — used by the Super Galacha chat feature.
    /// Plain text output (no JSON mode). Caller builds the full message list.
    pub async fn chat_text(
        &self,
        messages: Vec<ChatTurn>,
        max_tokens: u32,
    ) -> Result<ChatTextResult, AppError> {
        let json_msgs: Vec<serde_json::Value> = messages
            .iter()
            .map(|m| serde_json::json!({"role": m.role, "content": m.content}))
            .collect();

        let body = serde_json::json!({
            "model": self.model,
            "messages": json_msgs,
            "max_tokens": max_tokens,
            "temperature": 0.3,
        });

        let resp = self
            .http
            .post(&self.base_url)
            .bearer_auth(&self.api_key)
            .json(&body)
            .send()
            .await
            .map_err(|e| AppError::Internal(format!("llm http error: {e}")))?;

        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| AppError::Internal(format!("llm body error: {e}")))?;

        if !status.is_success() {
            return Err(AppError::Internal(format!("llm {status}: {text}")));
        }

        let parsed: ChatResponse = serde_json::from_str(&text)
            .map_err(|e| AppError::Internal(format!("llm parse error: {e}, body: {text}")))?;

        let content = parsed
            .choices
            .first()
            .ok_or_else(|| AppError::Internal("llm: empty choices".to_string()))?
            .message
            .content
            .clone();

        Ok(ChatTextResult {
            content,
            tokens_in: parsed.usage.as_ref().map(|u| u.prompt_tokens),
            tokens_out: parsed.usage.as_ref().map(|u| u.completion_tokens),
            model: self.model.clone(),
        })
    }

    async fn generate(&self, input: &LlmBucketInput<'_>) -> Result<LlmBucketOutput, AppError> {
        let system = SYSTEM_PROMPT;
        let user = render_user_prompt(input);

        let body = serde_json::json!({
            "model": self.model,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            "response_format": {"type": "json_object"},
            "max_tokens": 500,
            "temperature": 0.2,
        });

        let resp = self
            .http
            .post(&self.base_url)
            .bearer_auth(&self.api_key)
            .json(&body)
            .send()
            .await
            .map_err(|e| AppError::Internal(format!("llm http error: {e}")))?;

        let status = resp.status();
        let text = resp
            .text()
            .await
            .map_err(|e| AppError::Internal(format!("llm body error: {e}")))?;

        if !status.is_success() {
            return Err(AppError::Internal(format!("llm {status}: {text}")));
        }

        let parsed: ChatResponse = serde_json::from_str(&text)
            .map_err(|e| AppError::Internal(format!("llm parse error: {e}, body: {text}")))?;

        let content = parsed
            .choices
            .first()
            .ok_or_else(|| AppError::Internal("llm: empty choices".to_string()))?
            .message
            .content
            .clone();

        let mut output: LlmBucketOutput = serde_json::from_str(&content).map_err(|e| {
            AppError::Internal(format!("llm content not JSON: {e}, content: {content}"))
        })?;

        if let Some(usage) = parsed.usage {
            output.tokens_in = Some(usage.prompt_tokens);
            output.tokens_out = Some(usage.completion_tokens);
        }

        Ok(output)
    }
}

// ══════════════════════════════════════════════════════════════════════
// Prompt construction
// ══════════════════════════════════════════════════════════════════════

const SYSTEM_PROMPT: &str = r#"You are a senior session analyst for Galacha, a product analytics platform for web and mobile apps in African markets.

Given a structured summary of ONE representative user session (pre-filtered, PII redacted), you must produce:

  1. narrative: a single human-readable sentence (<= 30 words) summarising what the user was trying to do, what happened, and the outcome. Do not invent facts.

  2. hypothesis: your best guess at the root cause of any friction, drop-off, or failure. If the session was successful, use the empty string.

  3. recommended_fix: a concrete engineering or product action the team should take. Be specific — name the URL, API endpoint, error code, UI element, or device class involved. If no action is needed, use the empty string.

Rules:
- Base every claim strictly on the data provided.
- Do NOT assume a business domain. The customer could be fintech, pharmacy, edtech, rideshare, health, SaaS — anything. Do not inject vocabulary from domains the data doesn't show.
- Do NOT add keys, commentary, or markdown. Respond with a single JSON object.

Output schema:
{"narrative": string, "hypothesis": string, "recommended_fix": string}
"#;

fn render_user_prompt(input: &LlmBucketInput<'_>) -> String {
    let f = input.features;
    let u = input.understanding;

    let mut s = String::with_capacity(2048);

    s.push_str(&format!("BUCKET: {}\n", u.bucket_label));
    s.push_str(&format!("INTENT: {} ({:?})\n", u.intent_label, u.intent_kind));
    s.push_str(&format!("OUTCOME: {}\n", u.outcome.as_str()));
    s.push_str(&format!("MATCHED_RULES: {:?}\n", u.matched_rules));
    s.push_str(&format!(
        "FRICTION_TAGS: {}\n\n",
        u.friction_tags.join(", ")
    ));

    s.push_str("CONTEXT:\n");
    s.push_str(&format!("  device:   {}\n", f.device_class));
    s.push_str(&format!("  network:  {}\n", f.network_quality));
    if let Some(c) = &f.connection_type {
        s.push_str(&format!("  conn:     {c}\n"));
    }
    if let Some(c) = &f.country {
        s.push_str(&format!("  country:  {c}\n"));
    }
    if let Some(tz) = &f.timezone {
        s.push_str(&format!("  timezone: {tz}\n"));
    }
    s.push('\n');

    s.push_str("FEATURES:\n");
    s.push_str(&format!("  duration_ms:              {}\n", f.duration_ms));
    s.push_str(&format!("  active_duration_ms:       {}\n", f.active_duration_ms));
    s.push_str(&format!("  idle_gaps:                {}\n", f.idle_gap_count));
    s.push_str(&format!("  max_idle_ms:              {}\n", f.max_idle_ms));
    s.push_str(&format!("  pageview_count:           {}\n", f.pageview_count));
    s.push_str(&format!("  unique_urls:              {}\n", f.unique_urls));
    s.push_str(&format!("  click_count:              {}\n", f.click_count));
    s.push_str(&format!("  input_count:              {}\n", f.input_count));
    s.push_str(&format!("  rage_click_count:         {}\n", f.rage_click_count));
    s.push_str(&format!(
        "  api: total={} 2xx={} 4xx={} 5xx={} slow={} err={}\n",
        f.api_total, f.api_2xx, f.api_4xx, f.api_5xx, f.api_slow_count, f.api_error_count
    ));
    s.push_str(&format!("  unique_api_paths:         {}\n", f.unique_api_paths));
    s.push_str(&format!(
        "  duplicate_api_burst_count: {}\n",
        f.duplicate_api_burst_count
    ));
    if !f.top_duplicate_paths.is_empty() {
        s.push_str("  top_duplicate_paths:\n");
        for (path, count) in f.top_duplicate_paths.iter().take(5) {
            s.push_str(&format!("    {count}× {path}\n"));
        }
    }
    if let Some(avg) = f.avg_api_dur_ms {
        s.push_str(&format!("  avg_api_dur_ms:           {avg}\n"));
    }
    if let Some(max) = f.max_api_dur_ms {
        s.push_str(&format!("  max_api_dur_ms:           {max}\n"));
    }
    s.push_str(&format!("  js_error_count:           {}\n", f.js_error_count));
    if !f.api_error_urls.is_empty() {
        s.push_str("  api_error_urls:\n");
        for u in f.api_error_urls.iter().take(5) {
            s.push_str(&format!("    {u}\n"));
        }
    }
    if !f.api_slow_urls.is_empty() {
        s.push_str("  api_slow_urls:\n");
        for u in f.api_slow_urls.iter().take(5) {
            s.push_str(&format!("    {u}\n"));
        }
    }
    s.push('\n');

    s.push_str("URL TRAIL:\n");
    for url in &f.path_templates {
        s.push_str(&format!("  {url}\n"));
    }
    s.push('\n');

    s.push_str("TRACE (first 40 steps, redacted):\n");
    for (i, step) in input.trace.steps.iter().take(40).enumerate() {
        let body = match serde_json::to_string(&step.kind) {
            Ok(j) if j.len() > 160 => format!("{}…", &j[..160]),
            Ok(j) => j,
            Err(_) => "?".to_string(),
        };
        s.push_str(&format!("  {:>3}  +{:>6}ms  {}\n", i, step.t, body));
    }
    if input.trace.steps.len() > 40 {
        s.push_str(&format!(
            "  … ({} more steps)\n",
            input.trace.steps.len() - 40
        ));
    }

    s
}

// ══════════════════════════════════════════════════════════════════════
// Types
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Clone)]
pub struct LlmBucketInput<'a> {
    pub features: &'a SessionFeatures,
    pub understanding: &'a SessionUnderstanding,
    pub trace: &'a SessionTrace,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct LlmBucketOutput {
    #[serde(default)]
    pub narrative: String,
    #[serde(default)]
    pub hypothesis: String,
    #[serde(default)]
    pub recommended_fix: String,
    #[serde(default)]
    pub tokens_in: Option<i32>,
    #[serde(default)]
    pub tokens_out: Option<i32>,
}

/// Simple message pair for chat_text.
#[derive(Debug, Clone)]
pub struct ChatTurn {
    pub role: &'static str, // "system" | "user" | "assistant"
    pub content: String,
}

#[derive(Debug, Clone)]
pub struct ChatTextResult {
    pub content: String,
    pub tokens_in: Option<i32>,
    pub tokens_out: Option<i32>,
    pub model: String,
}

#[derive(Deserialize)]
struct ChatResponse {
    choices: Vec<ChatChoice>,
    #[serde(default)]
    usage: Option<ChatUsage>,
}

#[derive(Deserialize)]
struct ChatChoice {
    message: ChatMessage,
}

#[derive(Deserialize)]
struct ChatMessage {
    content: String,
}

#[derive(Deserialize)]
struct ChatUsage {
    prompt_tokens: i32,
    completion_tokens: i32,
}

// ══════════════════════════════════════════════════════════════════════
// Bucket-level integration
// ══════════════════════════════════════════════════════════════════════

/// If the bucket does not yet have an LLM narrative and an LLM backend is
/// configured, generate one and cache it on `session_buckets`. Safe to call
/// on every pipeline run — it only performs the API call when missing.
///
/// Any failure is logged but NOT propagated — the pipeline must stay green
/// even when the LLM is down or the key is bad. A degraded session gets a
/// rule-based narrative only.
pub async fn maybe_generate_bucket_llm(
    pool: &PgPool,
    llm: &LlmBackend,
    project_id: Uuid,
    trace: &SessionTrace,
    features: &SessionFeatures,
    understanding: &SessionUnderstanding,
) {
    let client = match llm {
        LlmBackend::None => return,
        LlmBackend::Http(c) => c.clone(),
    };

    // Skip if a narrative already exists for this bucket.
    let has_narrative: Option<bool> = match sqlx::query_scalar::<_, bool>(
        "SELECT llm_narrative IS NOT NULL
         FROM session_buckets
         WHERE project_id = $1 AND bucket_fingerprint = $2",
    )
    .bind(project_id)
    .bind(&understanding.bucket_fingerprint)
    .fetch_optional(pool)
    .await
    {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!("llm: bucket lookup failed: {e:?}");
            return;
        }
    };

    if matches!(has_narrative, Some(true)) {
        return;
    }

    let input = LlmBucketInput {
        features,
        understanding,
        trace,
    };

    let output = match client.generate(&input).await {
        Ok(o) => o,
        Err(e) => {
            tracing::warn!(
                bucket = %understanding.bucket_fingerprint,
                "llm generation failed: {e:?}"
            );
            return;
        }
    };

    let provider = client.provider();
    if let Err(e) = sqlx::query(
        "UPDATE session_buckets
         SET llm_narrative = $3,
             llm_hypothesis = $4,
             llm_recommended_fix = $5,
             llm_model = $6,
             llm_generated_at = NOW(),
             llm_tokens_in = $7,
             llm_tokens_out = $8
         WHERE project_id = $1 AND bucket_fingerprint = $2",
    )
    .bind(project_id)
    .bind(&understanding.bucket_fingerprint)
    .bind(&output.narrative)
    .bind(&output.hypothesis)
    .bind(&output.recommended_fix)
    .bind(provider)
    .bind(output.tokens_in)
    .bind(output.tokens_out)
    .execute(pool)
    .await
    {
        tracing::warn!("llm: bucket update failed: {e:?}");
        return;
    }

    tracing::info!(
        bucket = %understanding.bucket_fingerprint,
        provider = %provider,
        tokens_in = ?output.tokens_in,
        tokens_out = ?output.tokens_out,
        "llm narrative cached for bucket"
    );
}

// silence unused import warnings in builds that do not exercise StepKind.
#[allow(dead_code)]
fn _touch_stepkind(_: &StepKind) {}
