//! Feature extraction — Layer 2 of the understanding pipeline.
//!
//! Pure function over a [`SessionTrace`] → row of derived signals suitable
//! for rule classification, bucket fingerprinting, and aggregate queries.
//! **Strictly domain-agnostic.** The extractor knows nothing about payments,
//! checkouts, logins, or any other business vocabulary. It counts clicks,
//! inputs, form submits, errors, pageviews, and network outcomes. Domain
//! meaning is assigned by the classifier using per-project intent rules.
//!
//! No database access. No R2 access. No business-specific keyword matching.

use serde::{Deserialize, Serialize};

use super::trace::{SessionTrace, StepKind};

// ══════════════════════════════════════════════════════════════════════
// Types
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SessionFeatures {
    // ─ lifecycle ─
    pub duration_ms: i64,
    pub active_duration_ms: i64,
    pub idle_gap_count: usize,
    pub max_idle_ms: i64,
    pub first_interaction_ms: Option<i64>,
    pub time_to_first_api_ms: Option<i64>,

    // ─ journey ─
    pub pageview_count: usize,
    pub unique_urls: usize,
    pub url_path: Vec<String>,      // ordered, templated
    pub entry_url: Option<String>,
    pub exit_url: Option<String>,
    pub path_templates: Vec<String>,

    // ─ interaction ─
    pub click_count: usize,
    pub input_count: usize,
    pub scroll_count: usize,
    pub rage_click_count: usize,
    pub visibility_hidden_count: usize,
    pub click_targets: Vec<String>,

    // ─ network ─
    pub api_total: usize,
    pub api_2xx: usize,
    pub api_4xx: usize,
    pub api_5xx: usize,
    pub api_unknown: usize,
    pub api_slow_count: usize,
    pub api_error_count: usize,
    pub api_error_urls: Vec<String>,
    pub api_slow_urls: Vec<String>,
    pub unique_api_paths: usize,
    pub duplicate_api_burst_count: usize,
    pub top_duplicate_paths: Vec<(String, usize)>,
    pub avg_api_dur_ms: Option<i64>,
    pub max_api_dur_ms: Option<i64>,

    // ─ errors + warnings ─
    pub js_error_count: usize,
    pub console_error_count: usize,
    pub console_warn_count: usize,

    // ─ context ─
    pub device_class: String,
    pub connection_type: Option<String>,
    pub timezone: Option<String>,
    pub country: Option<String>,
    pub language: Option<String>,

    // ─ derived behavior signals (domain-agnostic) ─
    pub network_quality: String,          // fast | slow | flaky | unknown
    pub has_form_interaction: bool,       // typed in any input
    pub has_form_submit: bool,            // typed + clicked a button-like target
    pub has_multi_step_flow: bool,        // multiple pageviews + form submit
    pub ended_with_server_error: bool,    // final API was 5xx or had 5xx late
    pub ended_with_client_error: bool,    // 4xx present
    pub ended_with_js_error: bool,        // any js_error captured
    pub ended_with_rage: bool,            // rage clicks >= 3
}

// ══════════════════════════════════════════════════════════════════════
// Extractor
// ══════════════════════════════════════════════════════════════════════

pub fn extract_features(trace: &SessionTrace) -> SessionFeatures {
    let mut f = SessionFeatures::default();

    // Context
    f.device_class = trace.meta.device_class.clone();
    f.connection_type = trace.meta.connection_type.clone();
    f.timezone = trace.meta.timezone.clone();
    f.country = trace.meta.country.clone();
    f.language = trace.meta.language.clone();
    f.entry_url = trace.meta.entry_url.clone();
    f.duration_ms = trace.stats.duration_ms;

    let mut seen_urls: Vec<String> = Vec::new();
    let mut path_templates: Vec<String> = Vec::new();
    let mut api_paths: Vec<String> = Vec::new();
    let mut api_durations: Vec<i64> = Vec::new();
    let mut click_targets: Vec<String> = Vec::new();
    let mut last_t: i64 = 0;
    let mut active_ms: i64 = 0;
    let mut max_idle: i64 = 0;
    let mut idle_gaps: usize = 0;
    let mut first_interaction: Option<i64> = None;
    let mut first_api: Option<i64> = None;
    let mut last_nav_url: Option<String> = None;

    for step in &trace.steps {
        // Idle gap tracking
        let delta = step.t - last_t;
        if delta > 30_000 {
            idle_gaps += 1;
            if delta > max_idle {
                max_idle = delta;
            }
        } else {
            active_ms += delta;
        }
        last_t = step.t;

        match &step.kind {
            StepKind::Nav { url } => {
                f.pageview_count += 1;
                if !seen_urls.contains(url) {
                    seen_urls.push(url.clone());
                }
                let tmpl = templatize_url(url);
                if !path_templates.contains(&tmpl) {
                    path_templates.push(tmpl.clone());
                }
                f.url_path.push(tmpl);
                last_nav_url = Some(url.clone());
            }
            StepKind::Click { target, .. } => {
                f.click_count += 1;
                if first_interaction.is_none() {
                    first_interaction = Some(step.t);
                }
                if let Some(t) = target {
                    if click_targets.len() < 50 {
                        click_targets.push(t.clone());
                    }
                    // Button-like target + prior input = probable form submit.
                    let lower = t.to_ascii_lowercase();
                    let button_like = lower.starts_with("button")
                        || lower.contains("btn")
                        || lower.contains("cta")
                        || lower.contains("submit")
                        || lower.starts_with("a[type")
                        || lower.starts_with("input[type=submit");
                    if button_like && f.has_form_interaction {
                        f.has_form_submit = true;
                    }
                }
            }
            StepKind::Input { .. } => {
                f.input_count += 1;
                f.has_form_interaction = true;
                if first_interaction.is_none() {
                    first_interaction = Some(step.t);
                }
            }
            StepKind::Scroll { .. } => {
                f.scroll_count += 1;
            }
            StepKind::RageClick { .. } => {
                f.rage_click_count += 1;
            }
            StepKind::Visibility { state } => {
                if state == "hidden" {
                    f.visibility_hidden_count += 1;
                }
            }
            StepKind::Viewport { .. } => {}
            StepKind::Api {
                method: _,
                url,
                status,
                dur_ms,
                err,
            } => {
                f.api_total += 1;
                if first_api.is_none() {
                    first_api = Some(step.t);
                }
                match status {
                    Some(s) if *s >= 200 && *s < 300 => f.api_2xx += 1,
                    Some(s) if *s >= 400 && *s < 500 => f.api_4xx += 1,
                    Some(s) if *s >= 500 => f.api_5xx += 1,
                    _ => f.api_unknown += 1,
                }
                if *err {
                    f.api_error_count += 1;
                    if f.api_error_urls.len() < 20 {
                        f.api_error_urls.push(url.clone());
                    }
                }
                if let Some(d) = dur_ms {
                    api_durations.push(*d);
                    if *d > 2000 {
                        f.api_slow_count += 1;
                        if f.api_slow_urls.len() < 20 {
                            f.api_slow_urls.push(url.clone());
                        }
                    }
                }
                api_paths.push(templatize_path(url));
            }
            StepKind::JsError { .. } => {
                f.js_error_count += 1;
            }
            StepKind::Console { level, .. } => match level.as_str() {
                "error" => f.console_error_count += 1,
                "warn" => f.console_warn_count += 1,
                _ => {}
            },
        }
    }

    // Journey finalization
    f.unique_urls = seen_urls.len();
    f.path_templates = path_templates;
    f.exit_url = last_nav_url.or_else(|| f.entry_url.clone());
    f.click_targets = click_targets;

    // API derived
    let mut unique_api: Vec<String> = api_paths.iter().cloned().collect();
    unique_api.sort();
    unique_api.dedup();
    f.unique_api_paths = unique_api.len();

    // Duplicate bursts: any path hit ≥4 times in this session.
    let mut counts: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for p in &api_paths {
        *counts.entry(p.clone()).or_insert(0) += 1;
    }
    let mut top: Vec<(String, usize)> = counts.into_iter().filter(|(_, c)| *c >= 4).collect();
    top.sort_by(|a, b| b.1.cmp(&a.1));
    top.truncate(10);
    f.duplicate_api_burst_count = top.iter().map(|(_, c)| *c).sum();
    f.top_duplicate_paths = top;

    if !api_durations.is_empty() {
        let sum: i64 = api_durations.iter().sum();
        f.avg_api_dur_ms = Some(sum / api_durations.len() as i64);
        f.max_api_dur_ms = api_durations.iter().max().copied();
    }

    // Lifecycle
    f.first_interaction_ms = first_interaction;
    f.time_to_first_api_ms = first_api;
    f.active_duration_ms = active_ms;
    f.idle_gap_count = idle_gaps;
    f.max_idle_ms = max_idle;

    // Network quality heuristic
    f.network_quality = classify_network_quality(&f, &api_durations);

    // Behavior flags (derived from counts)
    f.ended_with_server_error = f.api_5xx > 0;
    f.ended_with_client_error = f.api_4xx > 0;
    f.ended_with_js_error = f.js_error_count > 0;
    f.ended_with_rage = f.rage_click_count >= 3;
    f.has_multi_step_flow = f.has_form_submit && f.pageview_count >= 2;

    f
}

// ══════════════════════════════════════════════════════════════════════
// URL templating (domain-agnostic)
// ══════════════════════════════════════════════════════════════════════

/// Collapse dynamic URL segments to stable templates.
///
/// UUIDs → `:uuid`, all-digit segments ≥3 chars → `:id`, long hex strings
/// ≥16 chars → `:hash`. Host preserved, query string stripped.
pub fn templatize_url(url: &str) -> String {
    let no_q = url.split('?').next().unwrap_or(url);
    if let Some(idx) = no_q.find("://") {
        let (scheme_host, rest) = split_host(&no_q[idx + 3..]);
        let host_part = &no_q[..idx + 3 + scheme_host.len()];
        format!("{}{}", host_part, templatize_path(rest))
    } else {
        templatize_path(no_q)
    }
}

fn split_host(rest: &str) -> (&str, &str) {
    match rest.find('/') {
        Some(i) => (&rest[..i], &rest[i..]),
        None => (rest, ""),
    }
}

pub fn templatize_path(path: &str) -> String {
    path.split('/')
        .map(|seg| {
            if seg.is_empty() {
                return seg.to_string();
            }
            if seg.len() == 36
                && seg.matches('-').count() == 4
                && seg.chars().all(|c| c.is_ascii_hexdigit() || c == '-')
            {
                return ":uuid".to_string();
            }
            if seg.len() >= 3 && seg.chars().all(|c| c.is_ascii_digit()) {
                return ":id".to_string();
            }
            if seg.len() >= 16 && seg.chars().all(|c| c.is_ascii_hexdigit()) {
                return ":hash".to_string();
            }
            seg.to_string()
        })
        .collect::<Vec<_>>()
        .join("/")
}

fn classify_network_quality(f: &SessionFeatures, durations: &[i64]) -> String {
    if durations.is_empty() {
        return "unknown".to_string();
    }
    if f.api_5xx > 0 || (f.api_error_count as f64 / f.api_total.max(1) as f64) > 0.1 {
        return "flaky".to_string();
    }
    let avg = durations.iter().sum::<i64>() / durations.len() as i64;
    if avg > 1500 || f.api_slow_count > 3 {
        return "slow".to_string();
    }
    "fast".to_string()
}

// ══════════════════════════════════════════════════════════════════════
// Tests
// ══════════════════════════════════════════════════════════════════════

#[cfg(test)]
mod tests {
    use super::*;
    use crate::intelligence::trace::{extract_trace, TraceConfig};
    use serde_json::Value;
    use std::{env, fs};

    #[test]
    fn features_from_real_session_sample() {
        let Ok(path) = env::var("GALACHA_TRACE_SAMPLE") else {
            eprintln!("skipped: set GALACHA_TRACE_SAMPLE to a session events.json path");
            return;
        };

        let raw = fs::read(&path).expect("read sample file");
        let events: Vec<Value> = serde_json::from_slice(&raw).expect("parse events");
        let trace = extract_trace(&events, &TraceConfig::default());
        let features = extract_features(&trace);

        println!();
        println!("═════════════════════ SESSION FEATURES ═════════════════════");
        let pretty = serde_json::to_string_pretty(&features).unwrap();
        println!("{}", pretty);
        println!("════════════════════════════════════════════════════════════");

        let bytes = serde_json::to_vec(&features).unwrap().len();
        println!("features json bytes: {}", bytes);

        let out = "/tmp/galacha_features_sample.json";
        if fs::write(out, &pretty).is_ok() {
            println!("full features written to {out}");
        }
    }

    #[test]
    fn templatize_basic() {
        assert_eq!(
            templatize_url("https://shop.co.tz/product/shoes-red-42?ref=ig"),
            "https://shop.co.tz/product/shoes-red-42"
        );
        assert_eq!(
            templatize_url("https://api.co/v1/orders/1234567"),
            "https://api.co/v1/orders/:id"
        );
        assert_eq!(
            templatize_url("https://api.co/users/550e8400-e29b-41d4-a716-446655440000"),
            "https://api.co/users/:uuid"
        );
        assert_eq!(
            templatize_path("/sessions/0012b791645640408"),
            "/sessions/:hash"
        );
    }
}
