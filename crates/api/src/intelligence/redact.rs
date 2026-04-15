//! Aggressive PII redaction helpers.
//!
//! Default stance: assume any input text is sensitive. Never store the
//! literal text in a trace. Emit a placeholder describing the likely
//! category and length so downstream reasoning still has signal.

/// Replace raw input text with a category+length placeholder.
pub fn classify_input(target_hint: &str, text: &str) -> String {
    let lower = target_hint.to_ascii_lowercase();
    let len = text.chars().count();

    if lower.contains("password") {
        return format!("<redacted:password len={len}>");
    }
    if lower.contains("email") {
        return format!("<redacted:email len={len}>");
    }
    if lower.contains("phone") || lower.contains("tel") || lower.contains("msisdn") {
        return format!("<redacted:phone len={len}>");
    }
    if lower.contains("card") || lower.contains("cvv") || lower.contains("ccnumber") {
        return "<redacted:card>".to_string();
    }
    if lower.contains("otp") || lower.contains("code") {
        return format!("<redacted:otp len={len}>");
    }

    // Content-based heuristics (when selector gave nothing)
    if text.contains('@') && text.contains('.') {
        return format!("<redacted:email len={len}>");
    }
    let digit_count = text.chars().filter(|c| c.is_ascii_digit()).count();
    let allowed_numeric = text.chars().all(|c| c.is_ascii_digit() || c == ' ' || c == '+' || c == '-');
    if digit_count >= 8 && allowed_numeric {
        return format!("<redacted:numeric len={len}>");
    }

    format!("<redacted len={len}>")
}

/// Reduce a CSS selector to a stable field hint.
///
/// `"input#email.w-full.min-w-0.rounded-md"` → `"input#email"`.
/// Drops class soup (unstable, framework-generated, huge tokens).
pub fn extract_field_hint(target: &str) -> Option<String> {
    let trimmed = target.trim();
    if trimmed.is_empty() {
        return None;
    }
    let primary = trimmed.split('.').next()?;
    Some(primary.to_string())
}

/// Strip query string from a URL. Tokens commonly live there.
pub fn strip_query(url: &str) -> String {
    url.split('?').next().unwrap_or(url).to_string()
}
