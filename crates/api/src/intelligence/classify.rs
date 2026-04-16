//! Rule classifier — Layer 3 of the understanding pipeline.
//!
//! ## Design
//!
//! The classifier is **strictly domain-agnostic**. It has no knowledge of
//! payments, checkouts, logins, enrollments, prescriptions, ride bookings,
//! or any other vertical. Two layers of intent resolution:
//!
//! 1. **Generic behavioral intent** — always available. Derived purely
//!    from interaction patterns: bounce / browse / form_flow / errored /
//!    rage_abandon / unknown. Works for every customer on day one.
//!
//! 2. **Project intent rules** — opt-in per project. The customer defines
//!    their own vocabulary:
//!    - pharmacy: `order_medicine` (`/order`, completion `/order/confirmed`)
//!    - edtech:   `enroll`         (`/courses/*/enroll`, completion `/enrolled`)
//!    - fintech:  `deposit`        (`/deposit`, completion `/deposit/success`)
//!    When a rule matches a session's URL trail, it overrides the generic
//!    label. When none match, the generic label is kept.
//!
//! Outcome classification is always universal: `success`, `dropoff`,
//! `technical_failure`, `rage_abandon`, `bounce`, `in_progress`. The
//! meaning of "success" is determined by either a project's intent rule
//! completion pattern OR by a set of universal terminal-page heuristics
//! (configurable, empty by default).

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::features::{templatize_path, SessionFeatures};

// ══════════════════════════════════════════════════════════════════════
// Types
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionUnderstanding {
    pub intent_label: String,      // free-form; matches a rule name or a generic tag
    pub intent_kind: IntentKind,   // where the label came from
    pub outcome: Outcome,
    pub journey_stage: JourneyStage,
    pub friction_tags: Vec<String>,
    pub value_score: f32,
    pub friction_score: f32,
    pub bucket_fingerprint: String,
    pub bucket_label: String,
    pub narrative: String,
    pub matched_rules: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IntentKind {
    /// Label comes from a customer-defined project rule.
    Configured,
    /// Label is a universal behavioral category (form_flow, bounce, …).
    Generic,
    /// No meaningful pattern detected.
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Success,
    Dropoff,
    TechnicalFailure,
    RageAbandon,
    Bounce,
    InProgress,
}

impl Outcome {
    pub fn as_str(self) -> &'static str {
        match self {
            Outcome::Success => "success",
            Outcome::Dropoff => "dropoff",
            Outcome::TechnicalFailure => "technical_failure",
            Outcome::RageAbandon => "rage_abandon",
            Outcome::Bounce => "bounce",
            Outcome::InProgress => "in_progress",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JourneyStage {
    Landed,
    Explored,
    Engaged,
    Converted,
    Abandoned,
}

impl JourneyStage {
    fn as_str(self) -> &'static str {
        match self {
            JourneyStage::Landed => "landed",
            JourneyStage::Explored => "explored",
            JourneyStage::Engaged => "engaged",
            JourneyStage::Converted => "converted",
            JourneyStage::Abandoned => "abandoned",
        }
    }
}

// ══════════════════════════════════════════════════════════════════════
// Project configuration
// ══════════════════════════════════════════════════════════════════════

/// Per-project classification config. Fully optional — an empty config
/// yields purely generic (behavior-only) classification.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct IntentConfig {
    /// Named intent rules. First rule that matches a session's URL trail
    /// wins. Order them from most specific to least specific.
    pub rules: Vec<IntentRule>,

    /// Universal "success" URL substrings. If any session URL (nav trail)
    /// matches one of these, `outcome = Success`. Overridden per-rule when
    /// an intent rule matches with its own completion pattern.
    ///
    /// Default is **empty** — no global success heuristic. The customer
    /// is free to add `/success`, `/thank-you`, `/confirmed` etc.
    pub success_url_patterns: Vec<String>,

    /// Universal "error" URL substrings. Any match → `outcome = TechnicalFailure`.
    pub error_url_patterns: Vec<String>,

    /// Minimum importance weight for a rule that matches — used only by
    /// `value_score`. Customers can assign higher weights to revenue-critical
    /// flows so they bubble up in impact-ranked queries.
    #[serde(default)]
    pub default_weight: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IntentRule {
    pub name: String,
    /// URL substring(s) that must appear in the session nav trail for the
    /// rule to match. ANY match of ANY pattern qualifies.
    pub url_patterns: Vec<String>,
    /// Optional completion pattern. If set AND a matching URL is in the
    /// trail, the rule's outcome is `success`. If unset, the universal
    /// success heuristic (or generic outcome rules) apply.
    #[serde(default)]
    pub completion_url_patterns: Vec<String>,
    /// Optional weight for prioritization. Higher = more revenue/business impact.
    #[serde(default)]
    pub weight: f32,
}

// ══════════════════════════════════════════════════════════════════════
// Classifier entry point
// ══════════════════════════════════════════════════════════════════════

pub fn classify(features: &SessionFeatures, config: &IntentConfig) -> SessionUnderstanding {
    // Phase 1 — match project rules against the session's URL trail.
    let (matched_rule, matched_names) = match_project_rules(features, config);

    // Phase 2 — resolve label + intent_kind.
    let (intent_label, intent_kind) = match &matched_rule {
        Some(rule) => (rule.name.clone(), IntentKind::Configured),
        None => {
            let (label, kind) = generic_intent_label(features);
            (label, kind)
        }
    };

    // Phase 3 — determine outcome.
    let outcome = resolve_outcome(features, config, matched_rule.as_ref());

    // Phase 4 — rest of the derived fields.
    let journey_stage = infer_stage(features, outcome);
    let friction_tags = collect_friction(features);
    let friction_score = score_friction(features, &friction_tags);
    let value_score = score_value(
        features,
        outcome,
        matched_rule.as_ref().map(|r| r.weight).unwrap_or(config.default_weight),
    );

    let exit_template = features
        .exit_url
        .as_deref()
        .map(extract_path_template)
        .unwrap_or_else(|| "unknown".to_string());

    let bucket_fingerprint = compute_bucket_fingerprint(
        &intent_label,
        outcome,
        &exit_template,
        &features.device_class,
        &features.network_quality,
    );
    let bucket_label = format!(
        "{}·{}·{}·{}",
        intent_label,
        outcome.as_str(),
        features.device_class,
        features.network_quality
    );

    let narrative = render_narrative(
        features,
        &intent_label,
        intent_kind,
        outcome,
        &friction_tags,
    );

    SessionUnderstanding {
        intent_label,
        intent_kind,
        outcome,
        journey_stage,
        friction_tags,
        value_score,
        friction_score,
        bucket_fingerprint,
        bucket_label,
        narrative,
        matched_rules: matched_names,
    }
}

// ══════════════════════════════════════════════════════════════════════
// Project rule matching
// ══════════════════════════════════════════════════════════════════════

fn match_project_rules(
    features: &SessionFeatures,
    config: &IntentConfig,
) -> (Option<IntentRule>, Vec<String>) {
    if config.rules.is_empty() {
        return (None, Vec::new());
    }

    let trail_lower: Vec<String> = features
        .url_path
        .iter()
        .map(|u| u.to_ascii_lowercase())
        .collect();

    let mut all_matched: Vec<String> = Vec::new();
    let mut primary: Option<IntentRule> = None;

    // Iterate rules in declaration order; first match wins as primary.
    for rule in &config.rules {
        let hit = rule.url_patterns.iter().any(|pat| {
            let p = pat.to_ascii_lowercase();
            trail_lower.iter().any(|u| u.contains(&p))
        });
        if hit {
            all_matched.push(rule.name.clone());
            if primary.is_none() {
                primary = Some(rule.clone());
            }
        }
    }

    (primary, all_matched)
}

// ══════════════════════════════════════════════════════════════════════
// Generic behavioral intent (domain-agnostic)
// ══════════════════════════════════════════════════════════════════════

fn generic_intent_label(f: &SessionFeatures) -> (String, IntentKind) {
    // Use active_duration_ms (excludes >30s idle gaps) so a tab left open
    // for 5 hours doesn't pretend to be an "engaged" session.
    let active_ms = f.active_duration_ms.max(0);

    // Order matters: most specific pattern first.
    if f.ended_with_rage {
        return ("rage_abandon".to_string(), IntentKind::Generic);
    }
    if f.ended_with_server_error || f.ended_with_js_error {
        return ("errored".to_string(), IntentKind::Generic);
    }
    // Bounce: never engaged. Active time tiny + barely any clicks + 1 page.
    if f.pageview_count <= 1 && active_ms < 10_000 && f.click_count < 2 {
        return ("bounce".to_string(), IntentKind::Generic);
    }
    // Idle session: tab left open or recovered after long break.
    // pageview_count <= 2, active time tiny, but wall-clock duration big.
    // Treat as a separate (non-friction) pattern so it doesn't pollute the
    // engaged_browse/form_flow buckets.
    if active_ms < 5_000
        && f.click_count < 2
        && f.input_count == 0
        && f.duration_ms > 5 * 60_000
    {
        return ("idle_tab".to_string(), IntentKind::Generic);
    }
    if f.has_multi_step_flow {
        return ("form_flow".to_string(), IntentKind::Generic);
    }
    if f.has_form_interaction {
        return ("form_interaction".to_string(), IntentKind::Generic);
    }
    if f.pageview_count >= 3 && f.click_count >= 3 {
        return ("engaged_browse".to_string(), IntentKind::Generic);
    }
    if f.pageview_count >= 1 {
        return ("browse".to_string(), IntentKind::Generic);
    }
    ("unknown".to_string(), IntentKind::Unknown)
}

// ══════════════════════════════════════════════════════════════════════
// Outcome resolution
// ══════════════════════════════════════════════════════════════════════

fn resolve_outcome(
    f: &SessionFeatures,
    config: &IntentConfig,
    matched_rule: Option<&IntentRule>,
) -> Outcome {
    // Use active_duration_ms throughout — wall-clock duration is misleading
    // for any session where the user backgrounded the tab.
    let active_ms = f.active_duration_ms.max(0);

    // 1. Catastrophic signals always win.
    if f.ended_with_rage {
        return Outcome::RageAbandon;
    }
    if f.ended_with_server_error {
        return Outcome::TechnicalFailure;
    }

    let trail_lower: Vec<String> = f
        .url_path
        .iter()
        .map(|u| u.to_ascii_lowercase())
        .collect();

    // 2. Rule-specific completion pattern (only when a rule matched).
    if let Some(rule) = matched_rule {
        if !rule.completion_url_patterns.is_empty() {
            let hit = rule.completion_url_patterns.iter().any(|pat| {
                let p = pat.to_ascii_lowercase();
                trail_lower.iter().any(|u| u.contains(&p))
            });
            if hit {
                return Outcome::Success;
            }
            // A configured rule with a completion pattern that did NOT fire
            // is a genuine drop-off.
            if f.ended_with_client_error {
                return Outcome::TechnicalFailure;
            }
            return Outcome::Dropoff;
        }
    }

    // 3. Global success/error URL patterns from config.
    let global_success_hit = config
        .success_url_patterns
        .iter()
        .any(|p| trail_lower.iter().any(|u| u.contains(&p.to_ascii_lowercase())));
    if global_success_hit {
        return Outcome::Success;
    }
    let global_error_hit = config
        .error_url_patterns
        .iter()
        .any(|p| trail_lower.iter().any(|u| u.contains(&p.to_ascii_lowercase())));
    if global_error_hit {
        return Outcome::TechnicalFailure;
    }

    // 4. Behavioral fallback (no config, no matched rule).
    //
    // The goal: infer success from BEHAVIOUR, not from URL patterns.
    // A session that submitted a form, got 2xx APIs back, had no
    // errors, and stayed engaged is *probably* successful — even if
    // we don't know what "success" means in this customer's domain.
    //
    // The old rule marked all form_flow/form_interaction as
    // InProgress unless a completion_url was configured. That
    // massively undercounted success and made the product feel like
    // "everyone is struggling" — the exact false positive the user
    // flagged.

    let clean = !f.ended_with_server_error
        && !f.ended_with_client_error
        && !f.ended_with_js_error
        && !f.ended_with_rage;

    // Bounce: 1 page, almost no active time, almost no clicks.
    if f.pageview_count <= 1 && active_ms < 10_000 && f.click_count < 2 {
        return Outcome::Bounce;
    }
    // Idle tab: never engaged but session was open for ages.
    if active_ms < 5_000
        && f.click_count < 2
        && f.input_count == 0
        && f.duration_ms > 5 * 60_000
    {
        return Outcome::Bounce;
    }
    if f.ended_with_client_error {
        return Outcome::TechnicalFailure;
    }

    // ── Success signals (strongest first) ──

    // Form flow with API success: user submitted a multi-step form,
    // the backend returned 2xx, no crashes. Very likely completed.
    if f.has_multi_step_flow && f.api_2xx > 0 && clean {
        return Outcome::Success;
    }

    // Form interaction with API success + meaningful engagement:
    // user typed in inputs, APIs worked, stayed active >15s.
    if f.has_form_interaction && f.api_2xx > 0 && active_ms >= 15_000 && clean {
        return Outcome::Success;
    }

    // Multi-page browse with engagement (original rule).
    if f.pageview_count >= 2 && f.click_count >= 3 && active_ms >= 15_000 && clean {
        return Outcome::Success;
    }

    // SPA engagement: only 1 pageview but lots of interaction.
    // Many React/Next.js apps are SPAs — the user clicks through
    // screens without triggering rrweb type=4 nav events, so
    // pageview_count stays 1. Detect via click + active time.
    if f.click_count >= 5 && active_ms >= 20_000 && clean {
        return Outcome::Success;
    }

    // ── Remaining form flows without clear success → in_progress ──
    if f.has_multi_step_flow || f.has_form_interaction {
        // Form submitted but no 2xx, or errors present → not confirmed
        return Outcome::InProgress;
    }

    Outcome::InProgress
}

// ══════════════════════════════════════════════════════════════════════
// Journey stage
// ══════════════════════════════════════════════════════════════════════

fn infer_stage(f: &SessionFeatures, outcome: Outcome) -> JourneyStage {
    match outcome {
        Outcome::Success => JourneyStage::Converted,
        Outcome::RageAbandon | Outcome::Dropoff | Outcome::TechnicalFailure => {
            JourneyStage::Abandoned
        }
        Outcome::Bounce => JourneyStage::Landed,
        Outcome::InProgress => {
            if f.click_count > 5 || f.input_count > 0 {
                JourneyStage::Engaged
            } else if f.pageview_count > 1 {
                JourneyStage::Explored
            } else {
                JourneyStage::Landed
            }
        }
    }
}

// ══════════════════════════════════════════════════════════════════════
// Friction tags (domain-agnostic)
// ══════════════════════════════════════════════════════════════════════

fn collect_friction(f: &SessionFeatures) -> Vec<String> {
    let mut tags: Vec<String> = Vec::new();

    // Real friction signals only. Idle time, tab-switching, and long
    // wall-clock duration are NOT friction — a user leaving a tab open or
    // coming back after lunch is normal behaviour, not a struggle.
    if f.rage_click_count >= 3 {
        tags.push(format!("rage_clicks_{}", f.rage_click_count));
    }
    if f.api_5xx > 0 {
        tags.push(format!("api_5xx_{}", f.api_5xx));
    }
    if f.api_4xx > 0 {
        tags.push(format!("api_4xx_{}", f.api_4xx));
    }
    if f.api_slow_count > 0 {
        tags.push(format!("slow_api_{}", f.api_slow_count));
    }
    if f.js_error_count > 0 {
        tags.push(format!("js_errors_{}", f.js_error_count));
    }
    if f.duplicate_api_burst_count > 20 {
        tags.push(format!("duplicate_api_burst_{}", f.duplicate_api_burst_count));
    }
    if f.console_error_count > 0 {
        tags.push(format!("console_errors_{}", f.console_error_count));
    }
    if f.device_class == "mobile" && f.network_quality == "slow" {
        tags.push("mobile_slow_network".to_string());
    }
    if f.network_quality == "flaky" {
        tags.push("flaky_network".to_string());
    }

    tags
}

fn score_friction(f: &SessionFeatures, tags: &[String]) -> f32 {
    // Idle time deliberately excluded — long wall-clock duration is not
    // proof of pain. Only real failure/slowness signals contribute.
    let mut score = 0.0_f32;
    score += (f.rage_click_count as f32) * 0.25;
    score += (f.api_5xx as f32) * 0.30;
    score += (f.api_4xx as f32) * 0.10;
    score += (f.js_error_count as f32) * 0.15;
    score += (f.api_slow_count as f32) * 0.05;
    if !tags.is_empty() {
        score += 0.05 * (tags.len() as f32).min(5.0);
    }
    score.min(1.0)
}

fn score_value(f: &SessionFeatures, outcome: Outcome, rule_weight: f32) -> f32 {
    // Project-configured rule weight dominates. When unset (0.0), we fall
    // back to a behavior-driven estimate so unconfigured projects still
    // get useful prioritization.
    let base_weight = if rule_weight > 0.0 {
        rule_weight.clamp(0.0, 1.0)
    } else if f.has_multi_step_flow {
        0.6
    } else if f.has_form_interaction {
        0.4
    } else if f.pageview_count >= 3 {
        0.25
    } else {
        0.1
    };

    let outcome_mult = match outcome {
        Outcome::Success => 1.0,
        Outcome::InProgress => 0.6,
        Outcome::Dropoff => 0.5,
        Outcome::TechnicalFailure => 0.4,
        Outcome::RageAbandon => 0.3,
        Outcome::Bounce => 0.1,
    };

    let engagement_bonus =
        (f.click_count as f32 / 50.0 + f.pageview_count as f32 / 10.0).min(0.2);

    (base_weight * outcome_mult + engagement_bonus).min(1.0)
}

// ══════════════════════════════════════════════════════════════════════
// Bucket fingerprint
// ══════════════════════════════════════════════════════════════════════

fn compute_bucket_fingerprint(
    intent_label: &str,
    outcome: Outcome,
    exit_template: &str,
    device_class: &str,
    network_quality: &str,
) -> String {
    let key = format!(
        "{}|{}|{}|{}|{}",
        intent_label,
        outcome.as_str(),
        exit_template,
        device_class,
        network_quality
    );
    let digest = Sha256::digest(key.as_bytes());
    hex::encode(&digest[..5])
}

fn extract_path_template(url: &str) -> String {
    if let Some(idx) = url.find("://") {
        let rest = &url[idx + 3..];
        let path = match rest.find('/') {
            Some(i) => &rest[i..],
            None => "/",
        };
        templatize_path(path)
    } else {
        templatize_path(url)
    }
}

// ══════════════════════════════════════════════════════════════════════
// Narrative (rule-based, no LLM)
// ══════════════════════════════════════════════════════════════════════

fn render_narrative(
    f: &SessionFeatures,
    intent_label: &str,
    intent_kind: IntentKind,
    outcome: Outcome,
    friction: &[String],
) -> String {
    let device = match f.device_class.as_str() {
        "mobile" => "mobile user",
        "tablet" => "tablet user",
        _ => "desktop user",
    };
    let geo = match (&f.country, &f.timezone) {
        (Some(c), _) => format!("from {c}"),
        (None, Some(tz)) => format!("in timezone {tz}"),
        _ => String::new(),
    };
    let net = match f.network_quality.as_str() {
        "slow" => "on a slow network ",
        "flaky" => "on a flaky network ",
        _ => "",
    };

    // Action phrasing: configured labels get "did <label>", generic labels
    // get a more humanised verb.
    let action = match (intent_kind, intent_label) {
        (IntentKind::Configured, label) => format!("worked on {label}"),
        (_, "bounce") => "landed and immediately left".to_string(),
        (_, "browse") => "browsed the site".to_string(),
        (_, "engaged_browse") => "engaged with the site".to_string(),
        (_, "form_interaction") => "filled out a form".to_string(),
        (_, "form_flow") => "went through a multi-step form flow".to_string(),
        (_, "rage_abandon") => "rage-clicked repeatedly and abandoned".to_string(),
        (_, "errored") => "hit an error".to_string(),
        (_, other) => format!("did '{other}'"),
    };

    let result = match outcome {
        Outcome::Success => "and completed successfully",
        Outcome::TechnicalFailure => "but hit a technical failure",
        Outcome::RageAbandon => "then rage-clicked and abandoned",
        Outcome::Dropoff => "then dropped off before finishing",
        Outcome::Bounce => "",
        Outcome::InProgress => "and is still in progress",
    };

    let dur_s = (f.duration_ms / 1000).max(0);
    let stats_bit = format!(
        "over {}s across {} pageview{} with {} click{} and {} API call{}",
        dur_s,
        f.pageview_count,
        s(f.pageview_count),
        f.click_count,
        s(f.click_count),
        f.api_total,
        s(f.api_total)
    );

    let friction_bit = if friction.is_empty() {
        String::new()
    } else {
        format!(" Friction: {}.", friction.join(", "))
    };

    let geo_bit = if geo.is_empty() {
        String::new()
    } else {
        format!(" {geo}")
    };

    let mut sentence = format!(
        "A {device}{geo_bit} {net}{action} {result}, {stats_bit}.{friction_bit}"
    );
    while sentence.contains("  ") {
        sentence = sentence.replace("  ", " ");
    }
    sentence.trim().to_string()
}

fn s(n: usize) -> &'static str {
    if n == 1 {
        ""
    } else {
        "s"
    }
}

// ══════════════════════════════════════════════════════════════════════
// Tests
// ══════════════════════════════════════════════════════════════════════

#[cfg(test)]
mod tests {
    use super::*;
    use crate::intelligence::features::extract_features;
    use crate::intelligence::trace::{extract_trace, TraceConfig};
    use serde_json::Value;
    use std::{env, fs};

    fn load_features() -> Option<SessionFeatures> {
        let path = env::var("GALACHA_TRACE_SAMPLE").ok()?;
        let raw = fs::read(&path).ok()?;
        let events: Vec<Value> = serde_json::from_slice(&raw).ok()?;
        let trace = extract_trace(&events, &TraceConfig::default());
        Some(extract_features(&trace))
    }

    #[test]
    fn classify_without_config_is_generic() {
        let Some(features) = load_features() else {
            eprintln!("skipped: set GALACHA_TRACE_SAMPLE");
            return;
        };

        let understanding = classify(&features, &IntentConfig::default());

        println!();
        println!("═════════ SESSION UNDERSTANDING (no config) ═════════");
        println!("{}", serde_json::to_string_pretty(&understanding).unwrap());
        println!("══════════════════════════════════════════════════════");
        println!();
        println!("NARRATIVE:\n  {}", understanding.narrative);
        println!();
        println!("BUCKET LABEL: {}", understanding.bucket_label);
        println!("BUCKET HASH:  {}", understanding.bucket_fingerprint);
    }

    #[test]
    fn classify_with_snippe_rules() {
        let Some(features) = load_features() else {
            eprintln!("skipped: set GALACHA_TRACE_SAMPLE");
            return;
        };

        // A customer (snippe.sh) configures their own intents.
        let config = IntentConfig {
            rules: vec![
                IntentRule {
                    name: "login".to_string(),
                    url_patterns: vec!["/login".to_string()],
                    completion_url_patterns: vec!["/dashboard".to_string()],
                    weight: 0.5,
                },
                IntentRule {
                    name: "kyc".to_string(),
                    url_patterns: vec!["/account/kyc".to_string()],
                    completion_url_patterns: vec!["/verification-overview".to_string()],
                    weight: 0.9,
                },
                IntentRule {
                    name: "manage_account".to_string(),
                    url_patterns: vec!["/dashboard/account".to_string()],
                    completion_url_patterns: vec![],
                    weight: 0.3,
                },
            ],
            success_url_patterns: vec![],
            error_url_patterns: vec![],
            default_weight: 0.2,
        };

        let understanding = classify(&features, &config);

        println!();
        println!("═════════ SESSION UNDERSTANDING (snippe config) ═════════");
        println!("{}", serde_json::to_string_pretty(&understanding).unwrap());
        println!("══════════════════════════════════════════════════════════");
        println!();
        println!("NARRATIVE:\n  {}", understanding.narrative);
        println!();
        println!("MATCHED RULES: {:?}", understanding.matched_rules);
        println!("BUCKET LABEL:  {}", understanding.bucket_label);
    }

    #[test]
    fn classify_with_pharmacy_rules_would_be_different() {
        let Some(features) = load_features() else {
            eprintln!("skipped: set GALACHA_TRACE_SAMPLE");
            return;
        };

        // Imagine the same session on a pharmacy platform. The URL trail
        // would be different in practice; here we just prove the classifier
        // stays agnostic — none of these rules match so we fall back to
        // generic behavior.
        let config = IntentConfig {
            rules: vec![
                IntentRule {
                    name: "order_medicine".to_string(),
                    url_patterns: vec!["/order".to_string(), "/pharmacy/cart".to_string()],
                    completion_url_patterns: vec!["/order/confirmed".to_string()],
                    weight: 1.0,
                },
                IntentRule {
                    name: "prescription_upload".to_string(),
                    url_patterns: vec!["/prescriptions/upload".to_string()],
                    completion_url_patterns: vec!["/prescriptions/verified".to_string()],
                    weight: 0.8,
                },
            ],
            success_url_patterns: vec![],
            error_url_patterns: vec![],
            default_weight: 0.2,
        };

        let understanding = classify(&features, &config);

        println!();
        println!("═════════ SESSION UNDERSTANDING (pharmacy config, no match) ═════════");
        println!("intent_label: {}", understanding.intent_label);
        println!("intent_kind:  {:?}", understanding.intent_kind);
        println!("outcome:      {:?}", understanding.outcome);
        println!("matched:      {:?}", understanding.matched_rules);
        println!();
        println!("NARRATIVE:\n  {}", understanding.narrative);
    }
}
