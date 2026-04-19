//! Per-page feature extraction.
//!
//! Segments a [`SessionTrace`] between Nav events. Everything between
//! two Nav steps (clicks, inputs, API calls, errors, scrolls) belongs
//! to that page. Each segment becomes a [`PageVisit`] — the ground truth
//! for what happened on that specific page in that specific session.
//!
//! `PageVisit`s are stored in `page_visits` and aggregated by the
//! discovery engine into `page_profiles` — the identity layer that
//! tells the system what each page IS.

use serde::{Deserialize, Serialize};

use super::features::templatize_url;
use super::trace::{SessionTrace, StepKind};

// ══════════════════════════════════════════════════════════════════════
// Types
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PageVisit {
    pub template: String,
    pub raw_url: String,
    pub position: usize,
    pub is_entry: bool,
    pub is_exit: bool,
    pub dwell_ms: i64,
    pub click_count: i32,
    pub input_count: i32,
    pub form_submit: bool,
    pub scroll_count: i32,
    pub api_total: i32,
    pub api_2xx: i32,
    pub api_4xx: i32,
    pub api_5xx: i32,
    pub api_slow: i32,
    pub js_error_count: i32,
    pub rage_click_count: i32,
    pub console_error_count: i32,
    pub input_fields: Vec<String>,
    pub click_targets: Vec<String>,
    pub api_endpoints: Vec<String>,
}

// ══════════════════════════════════════════════════════════════════════
// Extractor
// ══════════════════════════════════════════════════════════════════════

/// Walk the trace and emit one [`PageVisit`] per page visited.
///
/// A "page" is defined by a `Nav` step. Everything between two Nav steps
/// (or between the last Nav and the end of the trace) belongs to that page.
/// If the trace has no Nav steps, we use the entry_url from meta as the
/// single page.
pub fn extract_page_visits(trace: &SessionTrace) -> Vec<PageVisit> {
    // Find all Nav step indices + the URLs they navigate to.
    let nav_indices: Vec<(usize, &str)> = trace
        .steps
        .iter()
        .enumerate()
        .filter_map(|(i, step)| {
            if let StepKind::Nav { url } = &step.kind {
                Some((i, url.as_str()))
            } else {
                None
            }
        })
        .collect();

    if nav_indices.is_empty() {
        // No Nav events — single page from entry_url or nothing.
        if let Some(ref url) = trace.meta.entry_url {
            let mut visit = PageVisit {
                raw_url: url.clone(),
                template: templatize_url(url),
                position: 0,
                is_entry: true,
                is_exit: true,
                dwell_ms: trace.stats.duration_ms,
                ..Default::default()
            };
            // Count all steps as belonging to this single page.
            for step in &trace.steps {
                accumulate_step(&mut visit, step);
            }
            cap_arrays(&mut visit);
            return vec![visit];
        }
        return Vec::new();
    }

    let mut visits: Vec<PageVisit> = Vec::with_capacity(nav_indices.len());
    let total_steps = trace.steps.len();

    for (page_idx, (nav_step_idx, url)) in nav_indices.iter().enumerate() {
        let next_nav_step_idx = nav_indices
            .get(page_idx + 1)
            .map(|(i, _)| *i)
            .unwrap_or(total_steps);

        // Dwell = time from this Nav to the next Nav (or end of trace).
        let enter_t = trace.steps[*nav_step_idx].t;
        let leave_t = if page_idx + 1 < nav_indices.len() {
            trace.steps[nav_indices[page_idx + 1].0].t
        } else if let Some(last) = trace.steps.last() {
            last.t
        } else {
            enter_t
        };

        let mut visit = PageVisit {
            raw_url: url.to_string(),
            template: templatize_url(url),
            position: page_idx,
            is_entry: page_idx == 0,
            is_exit: page_idx + 1 == nav_indices.len(),
            dwell_ms: (leave_t - enter_t).max(0),
            ..Default::default()
        };

        // Accumulate all steps between this Nav and the next Nav.
        // Start AFTER the Nav step itself (it's the navigation, not an action on the page).
        for step in trace.steps.iter().take(next_nav_step_idx).skip(nav_step_idx + 1) {
            accumulate_step(&mut visit, step);
        }

        // Detect form_submit: inputs followed by a button-like click on this page.
        if visit.input_count > 0 {
            let has_button = visit.click_targets.iter().any(|t| {
                let lower = t.to_ascii_lowercase();
                lower.starts_with("button")
                    || lower.contains("btn")
                    || lower.contains("submit")
                    || lower.contains("cta")
            });
            visit.form_submit = has_button;
        }

        cap_arrays(&mut visit);
        visits.push(visit);
    }

    visits
}

/// Classify a step into the current page's counters.
fn accumulate_step(visit: &mut PageVisit, step: &super::trace::TraceStep) {
    match &step.kind {
        StepKind::Click { target, .. } => {
            visit.click_count += 1;
            if let Some(t) = target {
                if visit.click_targets.len() < 20 {
                    visit.click_targets.push(t.clone());
                }
            }
        }
        StepKind::Input { field, .. } => {
            visit.input_count += 1;
            if let Some(f) = field {
                if !visit.input_fields.contains(f) && visit.input_fields.len() < 15 {
                    visit.input_fields.push(f.clone());
                }
            }
        }
        StepKind::Scroll { .. } => {
            visit.scroll_count += 1;
        }
        StepKind::Api {
            method,
            url,
            status,
            dur_ms,
            ..
        } => {
            visit.api_total += 1;
            match status {
                Some(s) if *s >= 200 && *s < 300 => visit.api_2xx += 1,
                Some(s) if *s >= 400 && *s < 500 => visit.api_4xx += 1,
                Some(s) if *s >= 500 => visit.api_5xx += 1,
                _ => {}
            }
            if dur_ms.map(|d| d > 2000).unwrap_or(false) {
                visit.api_slow += 1;
            }
            let ep = format!("{} {}", method, shorten_api(url));
            if !visit.api_endpoints.contains(&ep) && visit.api_endpoints.len() < 15 {
                visit.api_endpoints.push(ep);
            }
        }
        StepKind::JsError { .. } => {
            visit.js_error_count += 1;
        }
        StepKind::RageClick { .. } => {
            visit.rage_click_count += 1;
        }
        StepKind::Console { level, .. } => {
            if level == "error" {
                visit.console_error_count += 1;
            }
        }
        StepKind::Nav { .. } | StepKind::Visibility { .. } | StepKind::Viewport { .. } => {}
    }
}

fn shorten_api(url: &str) -> String {
    if let Some(idx) = url.find("://") {
        let rest = &url[idx + 3..];
        match rest.find('/') {
            Some(i) => rest[i..].to_string(),
            None => rest.to_string(),
        }
    } else {
        url.to_string()
    }
}

fn cap_arrays(visit: &mut PageVisit) {
    visit.input_fields.truncate(15);
    visit.click_targets.truncate(20);
    visit.api_endpoints.truncate(15);
}

// ══════════════════════════════════════════════════════════════════════
// Page type classification
// ══════════════════════════════════════════════════════════════════════

/// Infer what users are TRYING to do on a page from its aggregated
/// behavior. Distinct from page_type — page_type is "what is this page",
/// intent is "what does the user want here".
///
/// Examples:
///   /login (auth fields + submit)         → "authenticate"
///   /dashboard/account/kyc (form + verify) → "complete_verification"
///   /payment-pages/products (form)         → "create_resource"
///   /dashboard (long dwell + many clicks)  → "manage_workspace"
///   /success (short dwell + exit success)  → "view_confirmation"
pub fn classify_page_intent(
    template: &str,
    page_type: &str,
    avg_dwell_ms: i64,
    avg_inputs: f32,
    avg_clicks: f32,
    form_submit_rate: f32,
    common_input_fields: &[String],
    common_click_targets: &[String],
) -> &'static str {
    let lower = template.to_ascii_lowercase();

    // Auth intents — derived from auth-related inputs/URLs.
    if page_type == "auth" {
        if lower.contains("/register") || lower.contains("/signup") || lower.contains("/join") {
            return "register";
        }
        return "authenticate";
    }

    // Verification gates.
    if page_type == "verification" {
        if lower.contains("/email") || lower.contains("/verify-email") {
            return "verify_email";
        }
        if lower.contains("/kyc") || lower.contains("/identity") {
            return "complete_kyc";
        }
        if lower.contains("/kyb") || lower.contains("/business") {
            return "complete_business_verification";
        }
        if lower.contains("/onboarding") {
            return "complete_onboarding";
        }
        return "complete_verification";
    }

    // Completion / confirmation pages.
    if page_type == "completion" {
        return "view_confirmation";
    }

    // Form pages — distinguish create vs edit vs config.
    if page_type == "form" {
        // Look at click target hints.
        let targets_lower: String = common_click_targets
            .iter()
            .map(|t| t.to_ascii_lowercase())
            .collect::<Vec<_>>()
            .join(" ");
        if targets_lower.contains("create") || targets_lower.contains("add") || targets_lower.contains("new") {
            return "create_resource";
        }
        if targets_lower.contains("save") || targets_lower.contains("update") || targets_lower.contains("edit") {
            return "edit_resource";
        }
        // Look at field hints.
        let fields_lower: String = common_input_fields
            .iter()
            .map(|f| f.to_ascii_lowercase())
            .collect::<Vec<_>>()
            .join(" ");
        if fields_lower.contains("phone") || fields_lower.contains("address") || fields_lower.contains("card") {
            return "submit_personal_info";
        }
        return "submit_form";
    }

    // Workspace pages.
    if page_type == "workspace" {
        if avg_inputs > 0.3 {
            return "configure_workspace";
        }
        return "manage_workspace";
    }

    // Landing / browse pages.
    if page_type == "landing" {
        return "explore_landing";
    }
    if page_type == "browse" {
        if avg_clicks > 3.0 && avg_dwell_ms > 20_000 {
            return "explore_content";
        }
        return "browse";
    }

    if page_type == "error_prone" {
        return "encounter_errors";
    }

    "unknown"
}

/// Classify a page template based on its aggregated profile.
pub fn classify_page_type(
    entry_rate: f32,
    exit_success_rate: f32,
    exit_failure_rate: f32,
    avg_dwell_ms: i64,
    avg_inputs: f32,
    form_submit_rate: f32,
    error_rate: f32,
    common_input_fields: &[String],
    template: &str,
) -> &'static str {
    let lower = template.to_ascii_lowercase();

    // Auth page: has email/password inputs OR URL signals auth.
    let has_auth_fields = common_input_fields.iter().any(|f| {
        let fl = f.to_ascii_lowercase();
        fl.contains("email") || fl.contains("password") || fl.contains("login")
    });
    let url_signals_auth = lower.contains("/login")
        || lower.contains("/signin")
        || lower.contains("/register")
        || lower.contains("/signup");
    if (has_auth_fields && form_submit_rate > 0.2) || url_signals_auth {
        return "auth";
    }

    // Verification/gate page: URLs with verify/confirm + high failure exit.
    let url_signals_verify = lower.contains("/verify")
        || lower.contains("/confirm")
        || lower.contains("/onboarding")
        || lower.contains("/kyc")
        || lower.contains("/kyb");
    if url_signals_verify {
        return "verification";
    }

    // Completion page: high exit_success_rate + short dwell + low inputs.
    if exit_success_rate > 0.4 && avg_dwell_ms < 15_000 && avg_inputs < 1.0 {
        return "completion";
    }

    // Success page by URL pattern.
    let url_signals_success = lower.contains("/success")
        || lower.contains("/thank")
        || lower.contains("/confirmed")
        || lower.contains("/complete");
    if url_signals_success {
        return "completion";
    }

    // Error-prone page: high error rate.
    if error_rate > 0.25 || exit_failure_rate > 0.6 {
        return "error_prone";
    }

    // Form page: has inputs + submit.
    if avg_inputs > 1.0 && form_submit_rate > 0.15 {
        return "form";
    }

    // Landing page: high entry rate.
    if entry_rate > 0.25 {
        return "landing";
    }

    // Workspace/dashboard: long dwell + many interactions.
    if avg_dwell_ms > 30_000 && (avg_inputs > 0.5 || form_submit_rate > 0.0) {
        return "workspace";
    }

    "browse"
}
