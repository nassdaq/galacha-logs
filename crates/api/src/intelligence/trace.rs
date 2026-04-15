//! Trace extractor: raw event array → compact, redacted [`SessionTrace`].
//!
//! Drops high-noise rrweb sources (mutations, mouse moves, touch moves,
//! full DOM snapshots). Filters out self-analytics traffic and static
//! assets from the network stream. Redacts input text.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::redact;

// ══════════════════════════════════════════════════════════════════════
// Types
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionTrace {
    pub meta: TraceMeta,
    pub steps: Vec<TraceStep>,
    pub stats: TraceStats,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TraceMeta {
    pub entry_url: Option<String>,
    pub referrer: Option<String>,
    pub user_agent: Option<String>,
    pub device_class: String,
    pub connection_type: Option<String>,
    pub country: Option<String>,
    pub city: Option<String>,
    pub timezone: Option<String>,
    pub language: Option<String>,
    pub screen_width: Option<i64>,
    pub screen_height: Option<i64>,
    pub color_scheme: Option<String>,
    pub touch_support: Option<bool>,
    pub started_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TraceStep {
    /// ms offset from session start
    pub t: i64,
    #[serde(flatten)]
    pub kind: StepKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum StepKind {
    Nav {
        url: String,
    },
    Click {
        #[serde(skip_serializing_if = "Option::is_none")]
        target: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        x: Option<i64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        y: Option<i64>,
    },
    Input {
        #[serde(skip_serializing_if = "Option::is_none")]
        field: Option<String>,
        redacted: String,
    },
    Scroll {
        #[serde(skip_serializing_if = "Option::is_none")]
        x: Option<i64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        y: Option<i64>,
    },
    Api {
        method: String,
        url: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        status: Option<i64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        dur_ms: Option<i64>,
        err: bool,
    },
    JsError {
        message: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        source: Option<String>,
    },
    Console {
        level: String,
        message: String,
    },
    RageClick {
        #[serde(skip_serializing_if = "Option::is_none")]
        target: Option<String>,
        clicks: i64,
    },
    Visibility {
        state: String,
    },
    Viewport {
        w: i64,
        h: i64,
    },
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct TraceStats {
    pub raw_event_count: usize,
    pub kept_step_count: usize,
    pub duration_ms: i64,
    pub dropped_self_network: usize,
    pub dropped_static_assets: usize,
    pub dropped_rrweb_noise: usize,
    pub deduped_clicks: usize,
}

// ══════════════════════════════════════════════════════════════════════
// Config
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Clone)]
pub struct TraceConfig {
    /// Network requests to any of these hosts are treated as self-analytics
    /// noise and excluded from the trace. Always include the ingest host.
    pub ingest_hosts: Vec<String>,
    /// Drop rrweb input events (source=5) entirely when true.
    /// When false, they still get redacted — never store raw text.
    pub drop_input_events: bool,
}

impl Default for TraceConfig {
    fn default() -> Self {
        Self {
            ingest_hosts: vec![
                "api.galacha.me".to_string(),
                "galacha.me/api/v1/events".to_string(),
                "localhost:3001".to_string(),
            ],
            drop_input_events: false,
        }
    }
}

// ══════════════════════════════════════════════════════════════════════
// Extractor
// ══════════════════════════════════════════════════════════════════════

/// Convert a raw event stream (rrweb + custom) into a compact, redacted trace.
pub fn extract_trace(events: &[Value], cfg: &TraceConfig) -> SessionTrace {
    let mut meta = TraceMeta::default();
    let mut steps: Vec<TraceStep> = Vec::with_capacity(events.len() / 10);
    let mut stats = TraceStats {
        raw_event_count: events.len(),
        ..Default::default()
    };

    // Session start = earliest timestamp.
    let started_at = events
        .iter()
        .filter_map(|e| e.get("timestamp").and_then(|v| v.as_i64()))
        .min()
        .unwrap_or(0);
    meta.started_at_ms = started_at;

    // Pull the first session_meta for device/geo context.
    if let Some(sm) = events
        .iter()
        .find(|e| e.get("type").and_then(|v| v.as_str()) == Some("session_meta"))
    {
        meta.entry_url = sm.get("url").and_then(|v| v.as_str()).map(String::from);
        meta.referrer = sm.get("referrer").and_then(|v| v.as_str()).map(String::from);
        meta.user_agent = sm.get("userAgent").and_then(|v| v.as_str()).map(String::from);
        meta.connection_type = sm.get("connectionType").and_then(|v| v.as_str()).map(String::from);
        meta.country = sm.get("country").and_then(|v| v.as_str()).map(String::from);
        meta.city = sm.get("city").and_then(|v| v.as_str()).map(String::from);
        meta.timezone = sm.get("timezone").and_then(|v| v.as_str()).map(String::from);
        meta.language = sm.get("language").and_then(|v| v.as_str()).map(String::from);
        meta.screen_width = sm.get("screenWidth").and_then(|v| v.as_i64());
        meta.screen_height = sm.get("screenHeight").and_then(|v| v.as_i64());
        meta.color_scheme = sm.get("colorScheme").and_then(|v| v.as_str()).map(String::from);
        meta.touch_support = sm.get("touchSupport").and_then(|v| v.as_bool());
        meta.device_class = classify_device(
            meta.user_agent.as_deref(),
            meta.screen_width,
            meta.touch_support,
        );
    }

    // Walk events and convert to trace steps.
    let mut last_nav: Option<String> = None;
    // Tracks the most recently clicked input-like field so that subsequent
    // rrweb source=5 input events (which lack a selector) can be redacted
    // with field-aware placeholders (`<redacted:email …>` etc.).
    let mut last_input_field: Option<String> = None;

    for e in events {
        let ts = e.get("timestamp").and_then(|v| v.as_i64()).unwrap_or(started_at);
        let t = (ts - started_at).max(0);

        let type_int = e.get("type").and_then(|v| v.as_i64());
        let type_str = e.get("type").and_then(|v| v.as_str());

        // rrweb numeric-typed events
        if let Some(i) = type_int {
            match i {
                2 => {
                    // Full DOM snapshot — megabytes of useless noise for reasoning.
                    stats.dropped_rrweb_noise += 1;
                }
                4 => {
                    // Meta (page load / SPA nav)
                    if let Some(href) = e.pointer("/data/href").and_then(|v| v.as_str()) {
                        if last_nav.as_deref() != Some(href) {
                            steps.push(TraceStep {
                                t,
                                kind: StepKind::Nav { url: href.to_string() },
                            });
                            last_nav = Some(href.to_string());
                        }
                    }
                }
                3 => {
                    let source = e.pointer("/data/source").and_then(|v| v.as_i64()).unwrap_or(-1);
                    match source {
                        0 | 1 | 4 | 6 => {
                            // mutation / mouse-move / viewport / touch-move — drop
                            stats.dropped_rrweb_noise += 1;
                        }
                        2 => {
                            // rrweb MouseInteractions sub-type: 0=MouseUp, 1=MouseDown,
                            // 2=Click, 3=ContextMenu, 4=DblClick, 5=Focus, 6=Blur,
                            // 7=TouchStart, 8=TouchMove_Departed, 9=TouchEnd.
                            // Only real clicks are reasoning-relevant.
                            let sub_type = e
                                .pointer("/data/type")
                                .and_then(|v| v.as_i64())
                                .unwrap_or(-1);
                            if sub_type != 2 && sub_type != 4 {
                                stats.dropped_rrweb_noise += 1;
                            } else {
                                let x = e.pointer("/data/x").and_then(|v| v.as_i64());
                                let y = e.pointer("/data/y").and_then(|v| v.as_i64());
                                steps.push(TraceStep {
                                    t,
                                    kind: StepKind::Click { target: None, x, y },
                                });
                            }
                        }
                        3 => {
                            let x = e.pointer("/data/x").and_then(|v| v.as_i64());
                            let y = e.pointer("/data/y").and_then(|v| v.as_i64());
                            steps.push(TraceStep {
                                t,
                                kind: StepKind::Scroll { x, y },
                            });
                        }
                        5 => {
                            if cfg.drop_input_events {
                                stats.dropped_rrweb_noise += 1;
                            } else {
                                let text = e
                                    .pointer("/data/text")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("");
                                // rrweb input events don't carry a selector — use
                                // the field from the most recent click to classify.
                                let hint = last_input_field.as_deref().unwrap_or("input");
                                let redacted = redact::classify_input(hint, text);
                                steps.push(TraceStep {
                                    t,
                                    kind: StepKind::Input {
                                        field: last_input_field.clone(),
                                        redacted,
                                    },
                                });
                            }
                        }
                        _ => {
                            stats.dropped_rrweb_noise += 1;
                        }
                    }
                }
                _ => {
                    // Unknown numeric rrweb type — ignore.
                }
            }
            continue;
        }

        // Custom string-typed events
        match type_str {
            Some("session_meta") => {
                // Already captured in meta above.
            }
            Some("mouse_click_detail") => {
                let raw_target = e.get("target").and_then(|v| v.as_str()).unwrap_or("");
                let target = redact::extract_field_hint(raw_target);

                // If this click landed on an input-like field, remember it so
                // subsequent rrweb input events inherit the field context.
                if let Some(ref hint) = target {
                    let lower = hint.to_ascii_lowercase();
                    if lower.starts_with("input")
                        || lower.starts_with("textarea")
                        || lower.starts_with("select")
                    {
                        last_input_field = Some(hint.clone());
                    }
                }

                let x = e.get("x").and_then(|v| v.as_i64());
                let y = e.get("y").and_then(|v| v.as_i64());
                steps.push(TraceStep {
                    t,
                    kind: StepKind::Click { target, x, y },
                });
            }
            Some("network_request") => {
                let url = e.get("url").and_then(|v| v.as_str()).unwrap_or("");
                if url.is_empty() {
                    continue;
                }
                let method = e
                    .get("method")
                    .and_then(|v| v.as_str())
                    .unwrap_or("GET")
                    .to_string();
                let status = e.get("status").and_then(|v| v.as_i64());
                let dur_ms = e.get("duration").and_then(|v| v.as_i64());
                let initiator = e.get("initiator").and_then(|v| v.as_str()).unwrap_or("");

                if cfg.ingest_hosts.iter().any(|h| url.contains(h)) {
                    stats.dropped_self_network += 1;
                    continue;
                }
                if is_static_asset(url, initiator) {
                    stats.dropped_static_assets += 1;
                    continue;
                }

                let clean_url = redact::strip_query(url);
                let err = matches!(status, Some(s) if s >= 400) || status.is_none();
                steps.push(TraceStep {
                    t,
                    kind: StepKind::Api {
                        method,
                        url: clean_url,
                        status,
                        dur_ms,
                        err,
                    },
                });
            }
            Some("console_log") => {
                let level = e
                    .get("level")
                    .and_then(|v| v.as_str())
                    .unwrap_or("log")
                    .to_string();
                let mut message = e
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                if message.len() > 240 {
                    message.truncate(240);
                    message.push('…');
                }
                steps.push(TraceStep {
                    t,
                    kind: StepKind::Console { level, message },
                });
            }
            Some("js_error") => {
                let message = e
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let source = e.get("source").and_then(|v| v.as_str()).map(String::from);
                steps.push(TraceStep {
                    t,
                    kind: StepKind::JsError { message, source },
                });
            }
            Some("rage_click") => {
                let target = e.get("target").and_then(|v| v.as_str()).map(String::from);
                let clicks = e.get("clicks").and_then(|v| v.as_i64()).unwrap_or(0);
                steps.push(TraceStep {
                    t,
                    kind: StepKind::RageClick { target, clicks },
                });
            }
            Some("visibility_change") => {
                let state = e
                    .get("state")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                steps.push(TraceStep {
                    t,
                    kind: StepKind::Visibility { state },
                });
            }
            Some("viewport_resize") => {
                // Not reasoning-valuable at volume — drop.
                stats.dropped_rrweb_noise += 1;
            }
            _ => {}
        }
    }

    steps.sort_by_key(|s| s.t);

    // Dedupe: rrweb source=2 click + custom mouse_click_detail fire within ~1ms
    // of each other at the same coordinates. Keep the one carrying a selector.
    let deduped = dedupe_clicks(&mut steps);
    stats.deduped_clicks = deduped;

    stats.kept_step_count = steps.len();
    stats.duration_ms = events
        .iter()
        .filter_map(|e| e.get("timestamp").and_then(|v| v.as_i64()))
        .max()
        .map(|m| m - started_at)
        .unwrap_or(0);

    SessionTrace { meta, steps, stats }
}

// ══════════════════════════════════════════════════════════════════════
// Helpers
// ══════════════════════════════════════════════════════════════════════

/// Drop targetless clicks that pair with a targeted click at the same coords
/// within a short time window. Returns the number of steps removed.
fn dedupe_clicks(steps: &mut Vec<TraceStep>) -> usize {
    const WINDOW_MS: i64 = 150;
    const COORD_EPS: i64 = 5;

    let n = steps.len();
    if n < 2 {
        return 0;
    }

    let mut keep = vec![true; n];

    for i in 0..n {
        let (t_i, x1, y1) = match &steps[i].kind {
            StepKind::Click {
                target: None,
                x: Some(x),
                y: Some(y),
            } => (steps[i].t, *x, *y),
            _ => continue,
        };

        // Forward scan
        let mut j = i + 1;
        while j < n {
            if steps[j].t - t_i > WINDOW_MS {
                break;
            }
            if let StepKind::Click {
                target: Some(_),
                x: Some(x2),
                y: Some(y2),
            } = &steps[j].kind
            {
                if (x1 - x2).abs() <= COORD_EPS && (y1 - y2).abs() <= COORD_EPS {
                    keep[i] = false;
                    break;
                }
            }
            j += 1;
        }
        if !keep[i] {
            continue;
        }

        // Backward scan
        let mut k = i;
        while k > 0 {
            k -= 1;
            if t_i - steps[k].t > WINDOW_MS {
                break;
            }
            if let StepKind::Click {
                target: Some(_),
                x: Some(x2),
                y: Some(y2),
            } = &steps[k].kind
            {
                if (x1 - x2).abs() <= COORD_EPS && (y1 - y2).abs() <= COORD_EPS {
                    keep[i] = false;
                    break;
                }
            }
        }
    }

    let removed = keep.iter().filter(|k| !**k).count();
    let mut idx = 0;
    steps.retain(|_| {
        let k = keep[idx];
        idx += 1;
        k
    });
    removed
}

fn classify_device(ua: Option<&str>, screen_width: Option<i64>, touch: Option<bool>) -> String {
    let ua = ua.unwrap_or("").to_ascii_lowercase();
    if ua.contains("ipad") || ua.contains("tablet") {
        return "tablet".to_string();
    }
    if ua.contains("mobile") || ua.contains("android") || ua.contains("iphone") {
        return "mobile".to_string();
    }
    if touch == Some(true) && screen_width.unwrap_or(10_000) < 500 {
        return "mobile".to_string();
    }
    "desktop".to_string()
}

fn is_static_asset(url: &str, initiator: &str) -> bool {
    let no_q = url.split('?').next().unwrap_or(url);
    let lower = no_q.to_ascii_lowercase();
    if lower.contains("/_next/static/") || lower.contains("/static/media/") {
        return true;
    }
    const EXTS: &[&str] = &[
        ".js", ".mjs", ".css", ".woff", ".woff2", ".ttf", ".otf", ".eot", ".png", ".jpg",
        ".jpeg", ".gif", ".svg", ".ico", ".webp", ".avif", ".map",
    ];
    if EXTS.iter().any(|ext| lower.ends_with(ext)) {
        return true;
    }
    matches!(initiator, "img" | "css" | "link" | "script" | "font")
}

// ══════════════════════════════════════════════════════════════════════
// Tests
// ══════════════════════════════════════════════════════════════════════

#[cfg(test)]
mod tests {
    use super::*;
    use std::{env, fs};

    /// Run against a real session dump by setting GALACHA_TRACE_SAMPLE to its path:
    ///
    /// ```text
    /// GALACHA_TRACE_SAMPLE=/path/to/events.json \
    ///   cargo test -p galacha-api intelligence::trace::tests::compress_real_session_sample -- --nocapture
    /// ```
    #[test]
    fn compress_real_session_sample() {
        let Ok(path) = env::var("GALACHA_TRACE_SAMPLE") else {
            eprintln!("skipped: set GALACHA_TRACE_SAMPLE to a session events.json path");
            return;
        };

        let raw = fs::read(&path).expect("read sample file");
        let raw_bytes = raw.len();
        let events: Vec<Value> = serde_json::from_slice(&raw).expect("parse events");

        let cfg = TraceConfig::default();
        let trace = extract_trace(&events, &cfg);

        let json = serde_json::to_vec(&trace).expect("serialize trace");
        let json_pretty = serde_json::to_string_pretty(&trace).expect("pretty");
        let trace_bytes = json.len();

        println!();
        println!("═════════════════════ TRACE EXTRACTOR ═════════════════════");
        println!("raw file bytes:       {:>12}", fmt_bytes(raw_bytes));
        println!("raw event count:      {:>12}", trace.stats.raw_event_count);
        println!("kept step count:      {:>12}", trace.stats.kept_step_count);
        println!("trace bytes (json):   {:>12}", fmt_bytes(trace_bytes));
        println!("compression ratio:    {:>11.1}x", raw_bytes as f64 / trace_bytes as f64);
        println!("duration:             {:>10.1}s", trace.stats.duration_ms as f64 / 1000.0);
        println!("dropped self net:     {:>12}", trace.stats.dropped_self_network);
        println!("dropped static:       {:>12}", trace.stats.dropped_static_assets);
        println!("dropped rrweb noise:  {:>12}", trace.stats.dropped_rrweb_noise);
        println!("deduped clicks:       {:>12}", trace.stats.deduped_clicks);
        println!("════════════════════════════════════════════════════════════");
        println!();
        println!("── META ─────────────────────────────────────────────────────");
        println!("{}", serde_json::to_string_pretty(&trace.meta).unwrap());
        println!();
        println!("── FIRST 50 STEPS ───────────────────────────────────────────");
        for (i, step) in trace.steps.iter().take(50).enumerate() {
            let s = serde_json::to_string(&step.kind).unwrap();
            let s = if s.len() > 160 {
                format!("{}…", &s[..160])
            } else {
                s
            };
            println!("  {:>3}  +{:>6}ms  {}", i, step.t, s);
        }
        if trace.steps.len() > 50 {
            println!("  … ({} more steps)", trace.steps.len() - 50);
        }
        println!();

        // Compression sanity: the trace should be a fraction of the raw payload.
        assert!(
            trace_bytes * 5 < raw_bytes,
            "trace {} should be <1/5 of raw {}",
            trace_bytes,
            raw_bytes
        );

        // Dump pretty trace to /tmp for inspection.
        let out = "/tmp/galacha_trace_sample.json";
        if fs::write(out, &json_pretty).is_ok() {
            println!("full pretty trace written to {out}");
        }
    }

    fn fmt_bytes(n: usize) -> String {
        if n >= 1_048_576 {
            format!("{:.2} MB", n as f64 / 1_048_576.0)
        } else if n >= 1024 {
            format!("{:.1} KB", n as f64 / 1024.0)
        } else {
            format!("{n} B")
        }
    }
}
