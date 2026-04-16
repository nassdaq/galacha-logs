//! Server-side PDF report generator.
//!
//! Builds a multi-page intelligence report for a project over a chosen
//! period, ready for product managers and stakeholders to download and
//! share. Pure Rust — `printpdf` with built-in Helvetica fonts, no TTFs
//! shipped, no headless browser.
//!
//! Layout (A4):
//!   Page 1 — Cover + key metrics + sessions/day sparkline
//!   Page 2 — Executive summary + intent × outcome distribution
//!   Page 3+ — Top behaviour patterns (one bucket per card)
//!   Last page — Top friction signals + recommendations
//!
//! All drawing goes through small helpers (`text_at`, `box_at`, `bar_chart`,
//! `wrap_text`, `footer`) so the layout stays readable.

use chrono::{DateTime, Utc};
use printpdf::{
    path::PaintMode, BuiltinFont, Color, IndirectFontRef, Line, Mm, PdfDocument,
    PdfDocumentReference, PdfLayerReference, Point, Rect, Rgb,
};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppError;

// ══════════════════════════════════════════════════════════════════════
// Page geometry (A4 portrait, mm)
// ══════════════════════════════════════════════════════════════════════

const PAGE_W: f64 = 210.0;
const PAGE_H: f64 = 297.0;
const MARGIN_L: f64 = 18.0;
const MARGIN_R: f64 = 18.0;
const MARGIN_T: f64 = 22.0;
const MARGIN_B: f64 = 22.0;

const CONTENT_W: f64 = PAGE_W - MARGIN_L - MARGIN_R;
const TOP: f64 = PAGE_H - MARGIN_T;
const BOTTOM: f64 = MARGIN_B;

// ══════════════════════════════════════════════════════════════════════
// Brand palette (RGB 0-1)
// ══════════════════════════════════════════════════════════════════════

const C_INK: (f64, f64, f64) = (0.04, 0.04, 0.06);
const C_MUTED: (f64, f64, f64) = (0.45, 0.47, 0.51);
const C_FAINT: (f64, f64, f64) = (0.62, 0.65, 0.69);
const C_HAIR: (f64, f64, f64) = (0.89, 0.90, 0.92);
const C_GLOW: (f64, f64, f64) = (0.55, 0.36, 0.96); // brand purple
const C_OK: (f64, f64, f64) = (0.13, 0.78, 0.36);
const C_WARN: (f64, f64, f64) = (0.96, 0.62, 0.04);
const C_BAD: (f64, f64, f64) = (0.93, 0.27, 0.27);

// ══════════════════════════════════════════════════════════════════════
// Data model — what we hydrate before drawing
// ══════════════════════════════════════════════════════════════════════

#[derive(Debug, Clone, Default)]
struct ReportData {
    project_name: String,
    period_days: i32,
    generated_at: DateTime<Utc>,

    // Intelligence totals
    sessions_classified: i64,
    unique_buckets: i64,
    avg_value: f32,
    avg_friction: f32,
    bucket_count: i64,
    llm_covered_buckets: i64,

    // Time series (last N days)
    sessions_per_day: Vec<(String, i64)>,

    // Buckets
    top_buckets: Vec<BucketRow>,

    // Distributions
    intent_outcome: Vec<IntentOutcomeRow>,
    top_friction: Vec<(String, i64)>,
    device_mix: Vec<(String, i64)>,
    top_countries: Vec<(String, i64)>,

    // ── Analytics snapshot ──
    total_sessions: i64,
    total_events: i64,
    unique_visitors: i64,
    avg_duration_ms: i64,
    bounce_rate: f32,
    error_rate: f32,
    browser_mix: Vec<(String, i64)>,
    os_mix: Vec<(String, i64)>,
    top_pages: Vec<(String, i64)>,
    top_referrers: Vec<(String, i64)>,
    avg_lcp_ms: Option<f32>,
    avg_cls: Option<f32>,
    avg_ttfb_ms: Option<f32>,
}

#[derive(Debug, Clone)]
struct BucketRow {
    fingerprint: String,
    intent: String,
    outcome: String,
    device_class: String,
    network_quality: String,
    sample_size: i64,
    avg_value: f32,
    avg_friction: f32,
    llm_narrative: Option<String>,
    llm_hypothesis: Option<String>,
    llm_recommended_fix: Option<String>,
}

#[derive(Debug, Clone)]
struct IntentOutcomeRow {
    intent: String,
    outcome: String,
    count: i64,
}

// ══════════════════════════════════════════════════════════════════════
// Public entry point
// ══════════════════════════════════════════════════════════════════════

pub async fn generate_pdf_report(
    pool: &PgPool,
    project_id: Uuid,
    project_name: &str,
    days: i32,
) -> Result<Vec<u8>, AppError> {
    let data = hydrate(pool, project_id, project_name, days).await?;
    render_pdf(&data)
}

// ══════════════════════════════════════════════════════════════════════
// Data hydration — one shot per request
// ══════════════════════════════════════════════════════════════════════

async fn hydrate(
    pool: &PgPool,
    project_id: Uuid,
    project_name: &str,
    days: i32,
) -> Result<ReportData, AppError> {
    let mut data = ReportData {
        project_name: project_name.to_string(),
        period_days: days,
        generated_at: Utc::now(),
        ..Default::default()
    };

    // Totals
    if let Ok(Some((sessions, buckets, avg_v, avg_f))) =
        sqlx::query_as::<_, (i64, i64, Option<f32>, Option<f32>)>(
            r#"SELECT COUNT(*)::bigint,
                      COUNT(DISTINCT bucket_fingerprint)::bigint,
                      AVG(value_score)::real,
                      AVG(friction_score)::real
               FROM session_understandings
               WHERE project_id = $1
                 AND computed_at >= NOW() - ($2::int || ' days')::interval"#,
        )
        .bind(project_id)
        .bind(days)
        .fetch_optional(pool)
        .await
    {
        data.sessions_classified = sessions;
        data.unique_buckets = buckets;
        data.avg_value = avg_v.unwrap_or(0.0);
        data.avg_friction = avg_f.unwrap_or(0.0);
    }

    // LLM coverage
    if let Ok(Some((bcount, llm_count))) = sqlx::query_as::<_, (i64, i64)>(
        r#"SELECT COUNT(*)::bigint,
                  COUNT(*) FILTER (WHERE llm_narrative IS NOT NULL)::bigint
           FROM session_buckets
           WHERE project_id = $1"#,
    )
    .bind(project_id)
    .fetch_optional(pool)
    .await
    {
        data.bucket_count = bcount;
        data.llm_covered_buckets = llm_count;
    }

    // Sessions per day
    if let Ok(rows) = sqlx::query_as::<_, (chrono::NaiveDate, i64)>(
        r#"SELECT d::date,
                  COUNT(s.id)::bigint AS count
           FROM generate_series(
               (NOW() - ($2::int || ' days')::interval)::date,
               NOW()::date,
               '1 day'
           ) d
           LEFT JOIN sessions s ON s.created_at::date = d::date
             AND s.project_id = $1
             AND (s.metadata->>'userAgent' IS NOT NULL OR s.metadata->>'platform' IS NOT NULL)
           GROUP BY d::date
           ORDER BY d::date"#,
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool)
    .await
    {
        data.sessions_per_day = rows
            .into_iter()
            .map(|(d, c)| (d.format("%b %d").to_string(), c))
            .collect();
    }

    // Top buckets
    if let Ok(rows) = sqlx::query_as::<
        _,
        (
            String,
            String,
            String,
            String,
            String,
            i64,
            f32,
            f32,
            Option<String>,
            Option<String>,
            Option<String>,
        ),
    >(
        r#"SELECT bucket_fingerprint, intent_label, outcome,
                  device_class, network_quality, sample_size,
                  avg_value_score, avg_friction_score,
                  llm_narrative, llm_hypothesis, llm_recommended_fix
           FROM session_buckets
           WHERE project_id = $1
           ORDER BY sample_size DESC, avg_value_score DESC
           LIMIT 8"#,
    )
    .bind(project_id)
    .fetch_all(pool)
    .await
    {
        data.top_buckets = rows
            .into_iter()
            .map(|r| BucketRow {
                fingerprint: r.0,
                intent: r.1,
                outcome: r.2,
                device_class: r.3,
                network_quality: r.4,
                sample_size: r.5,
                avg_value: r.6,
                avg_friction: r.7,
                llm_narrative: r.8,
                llm_hypothesis: r.9,
                llm_recommended_fix: r.10,
            })
            .collect();
    }

    // Intent × outcome distribution
    if let Ok(rows) = sqlx::query_as::<_, (String, String, i64)>(
        r#"SELECT intent_label, outcome, COUNT(*)::bigint
           FROM session_understandings
           WHERE project_id = $1
             AND computed_at >= NOW() - ($2::int || ' days')::interval
           GROUP BY intent_label, outcome
           ORDER BY COUNT(*) DESC
           LIMIT 16"#,
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool)
    .await
    {
        data.intent_outcome = rows
            .into_iter()
            .map(|(intent, outcome, count)| IntentOutcomeRow {
                intent,
                outcome,
                count,
            })
            .collect();
    }

    // Top friction tags
    if let Ok(rows) = sqlx::query_as::<_, (String, i64)>(
        r#"SELECT tag, COUNT(*)::bigint
           FROM (
             SELECT UNNEST(friction_tags) AS tag
             FROM session_understandings
             WHERE project_id = $1
               AND computed_at >= NOW() - ($2::int || ' days')::interval
           ) t
           GROUP BY tag
           ORDER BY COUNT(*) DESC
           LIMIT 12"#,
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool)
    .await
    {
        data.top_friction = rows;
    }

    // Device mix from sessions metadata
    if let Ok(rows) = sqlx::query_as::<_, (String, i64)>(
        r#"SELECT CASE
                    WHEN metadata->>'userAgent' ILIKE '%tablet%' OR metadata->>'userAgent' ILIKE '%ipad%' THEN 'Tablet'
                    WHEN metadata->>'userAgent' ILIKE '%mobile%' OR metadata->>'userAgent' ILIKE '%iphone%' OR metadata->>'userAgent' ILIKE '%android%' THEN 'Mobile'
                    ELSE 'Desktop'
                  END AS device,
                  COUNT(*)::bigint
           FROM sessions
           WHERE project_id = $1
             AND created_at >= NOW() - ($2::int || ' days')::interval
             AND metadata->>'userAgent' IS NOT NULL
           GROUP BY device
           ORDER BY COUNT(*) DESC"#,
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool)
    .await
    {
        data.device_mix = rows;
    }

    // Top countries
    if let Ok(rows) = sqlx::query_as::<_, (Option<String>, i64)>(
        r#"SELECT metadata->>'country' AS country, COUNT(*)::bigint
           FROM sessions
           WHERE project_id = $1
             AND created_at >= NOW() - ($2::int || ' days')::interval
             AND metadata->>'country' IS NOT NULL
           GROUP BY metadata->>'country'
           ORDER BY COUNT(*) DESC
           LIMIT 7"#,
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool)
    .await
    {
        data.top_countries = rows
            .into_iter()
            .map(|(c, n)| (c.unwrap_or_else(|| "Unknown".to_string()), n))
            .collect();
    }

    // ── Analytics snapshot ──────────────────────────────────────────
    // Reuses the same filters as routes/analytics.rs so numbers match
    // what the dashboard shows.

    // Totals
    if let Ok(Some((sessions, events, visitors, avg_dur, bounce, err_rate))) =
        sqlx::query_as::<_, (i64, i64, i64, Option<i64>, f64, f64)>(
            r#"WITH base AS (
                 SELECT *,
                        EXTRACT(EPOCH FROM (COALESCE(end_time, start_time) - start_time)) AS dur_s
                 FROM sessions
                 WHERE project_id = $1
                   AND created_at >= NOW() - ($2::int || ' days')::interval
                   AND (metadata->>'userAgent' IS NOT NULL OR metadata->>'platform' IS NOT NULL)
               )
               SELECT COUNT(*)::bigint,
                      COALESCE(SUM(total_events), 0)::bigint,
                      COUNT(DISTINCT visitor_id)::bigint,
                      AVG(dur_s * 1000)::bigint,
                      COALESCE(
                        (COUNT(*) FILTER (WHERE dur_s < 10 AND total_events < 3))::float8
                         / NULLIF(COUNT(*), 0)::float8, 0
                      ),
                      COALESCE(
                        (COUNT(*) FILTER (WHERE error_count > 0))::float8
                         / NULLIF(COUNT(*), 0)::float8, 0
                      )
               FROM base"#,
        )
        .bind(project_id)
        .bind(days)
        .fetch_optional(pool)
        .await
    {
        data.total_sessions = sessions;
        data.total_events = events;
        data.unique_visitors = visitors;
        data.avg_duration_ms = avg_dur.unwrap_or(0);
        data.bounce_rate = bounce as f32;
        data.error_rate = err_rate as f32;
    }

    // Browser breakdown
    if let Ok(rows) = sqlx::query_as::<_, (String, i64)>(
        r#"SELECT CASE
                    WHEN metadata->>'userAgent' ILIKE '%Edg/%' THEN 'Edge'
                    WHEN metadata->>'userAgent' ILIKE '%OPR/%' OR metadata->>'userAgent' ILIKE '%Opera%' THEN 'Opera'
                    WHEN metadata->>'userAgent' ILIKE '%Firefox/%' THEN 'Firefox'
                    WHEN metadata->>'userAgent' ILIKE '%CriOS%' OR metadata->>'userAgent' ILIKE '%Chrome/%' THEN 'Chrome'
                    WHEN metadata->>'userAgent' ILIKE '%Safari/%' AND metadata->>'userAgent' NOT ILIKE '%Chrome%' THEN 'Safari'
                    ELSE 'Other'
                  END AS browser,
                  COUNT(*)::bigint
           FROM sessions
           WHERE project_id = $1
             AND created_at >= NOW() - ($2::int || ' days')::interval
             AND metadata->>'userAgent' IS NOT NULL
           GROUP BY browser
           ORDER BY COUNT(*) DESC
           LIMIT 6"#,
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool)
    .await
    {
        data.browser_mix = rows;
    }

    // OS breakdown
    if let Ok(rows) = sqlx::query_as::<_, (String, i64)>(
        r#"SELECT CASE
                    WHEN metadata->>'userAgent' ILIKE '%Android%' THEN 'Android'
                    WHEN metadata->>'userAgent' ILIKE '%iPhone%' OR metadata->>'userAgent' ILIKE '%iPad%' THEN 'iOS'
                    WHEN metadata->>'userAgent' ILIKE '%Windows%' THEN 'Windows'
                    WHEN metadata->>'userAgent' ILIKE '%Mac OS%' THEN 'macOS'
                    WHEN metadata->>'userAgent' ILIKE '%Linux%' AND metadata->>'userAgent' NOT ILIKE '%Android%' THEN 'Linux'
                    ELSE 'Other'
                  END AS os,
                  COUNT(*)::bigint
           FROM sessions
           WHERE project_id = $1
             AND created_at >= NOW() - ($2::int || ' days')::interval
             AND metadata->>'userAgent' IS NOT NULL
           GROUP BY os
           ORDER BY COUNT(*) DESC
           LIMIT 6"#,
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool)
    .await
    {
        data.os_mix = rows;
    }

    // Top pages
    if let Ok(rows) = sqlx::query_as::<_, (Option<String>, i64)>(
        r#"SELECT metadata->>'url' AS url, COUNT(*)::bigint
           FROM sessions
           WHERE project_id = $1
             AND created_at >= NOW() - ($2::int || ' days')::interval
             AND metadata->>'url' IS NOT NULL
           GROUP BY metadata->>'url'
           ORDER BY COUNT(*) DESC
           LIMIT 8"#,
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool)
    .await
    {
        data.top_pages = rows
            .into_iter()
            .map(|(u, n)| (u.unwrap_or_default(), n))
            .collect();
    }

    // Top referrers (collapsed to host)
    if let Ok(rows) = sqlx::query_as::<_, (String, i64)>(
        r#"SELECT CASE
                    WHEN metadata->>'referrer' IS NULL OR metadata->>'referrer' = '' THEN 'Direct'
                    ELSE SPLIT_PART(REPLACE(REPLACE(metadata->>'referrer', 'https://', ''), 'http://', ''), '/', 1)
                  END AS name,
                  COUNT(*)::bigint
           FROM sessions
           WHERE project_id = $1
             AND created_at >= NOW() - ($2::int || ' days')::interval
             AND metadata->>'userAgent' IS NOT NULL
           GROUP BY name
           ORDER BY COUNT(*) DESC
           LIMIT 8"#,
    )
    .bind(project_id)
    .bind(days)
    .fetch_all(pool)
    .await
    {
        data.top_referrers = rows;
    }

    // Core Web Vitals averages
    if let Ok(Some((lcp, cls, ttfb))) = sqlx::query_as::<_, (Option<f32>, Option<f32>, Option<f32>)>(
        r#"SELECT AVG(lcp)::real, AVG(cls)::real, AVG(ttfb)::real
           FROM performance_metrics
           WHERE project_id = $1
             AND created_at >= NOW() - ($2::int || ' days')::interval"#,
    )
    .bind(project_id)
    .bind(days)
    .fetch_optional(pool)
    .await
    {
        data.avg_lcp_ms = lcp;
        data.avg_cls = cls;
        data.avg_ttfb_ms = ttfb;
    }

    Ok(data)
}

// ══════════════════════════════════════════════════════════════════════
// PDF render
// ══════════════════════════════════════════════════════════════════════

fn render_pdf(data: &ReportData) -> Result<Vec<u8>, AppError> {
    let title = format!("Galacha Intelligence Report — {}", data.project_name);
    let (doc, page1, layer1) = PdfDocument::new(title, mm(PAGE_W), mm(PAGE_H), "cover");

    let helv = doc
        .add_builtin_font(BuiltinFont::Helvetica)
        .map_err(|e| AppError::Internal(format!("font helv: {e}")))?;
    let bold = doc
        .add_builtin_font(BuiltinFont::HelveticaBold)
        .map_err(|e| AppError::Internal(format!("font bold: {e}")))?;
    let oblique = doc
        .add_builtin_font(BuiltinFont::HelveticaOblique)
        .map_err(|e| AppError::Internal(format!("font oblique: {e}")))?;

    let fonts = Fonts {
        regular: helv,
        bold,
        oblique,
    };

    // Page 1 — Cover
    {
        let layer = doc.get_page(page1).get_layer(layer1);
        render_cover(&layer, &fonts, data, 1);
        footer(&layer, &fonts, data, 1);
    }

    // Page 2 — Executive summary + intent × outcome
    let mut page_no = 2;
    {
        let (page2, layer2) = doc.add_page(mm(PAGE_W), mm(PAGE_H), "summary");
        let layer = doc.get_page(page2).get_layer(layer2);
        render_summary(&layer, &fonts, data);
        footer(&layer, &fonts, data, page_no);
        page_no += 1;
    }

    // Page 3 — Analytics snapshot
    {
        let (p, l) = doc.add_page(mm(PAGE_W), mm(PAGE_H), "analytics");
        let layer = doc.get_page(p).get_layer(l);
        render_analytics(&layer, &fonts, data);
        footer(&layer, &fonts, data, page_no);
        page_no += 1;
    }

    // Pages 4+ — Top buckets (3 per page)
    let buckets_per_page = 3usize;
    let mut idx = 0usize;
    while idx < data.top_buckets.len() {
        let (p, l) = doc.add_page(mm(PAGE_W), mm(PAGE_H), &format!("buckets-{page_no}"));
        let layer = doc.get_page(p).get_layer(l);
        let chunk: Vec<&BucketRow> = data
            .top_buckets
            .iter()
            .skip(idx)
            .take(buckets_per_page)
            .collect();
        render_buckets_page(&layer, &fonts, &chunk, idx + 1, idx == 0);
        footer(&layer, &fonts, data, page_no);
        page_no += 1;
        idx += buckets_per_page;
    }

    // Last page — friction + recommendations
    {
        let (p, l) = doc.add_page(mm(PAGE_W), mm(PAGE_H), "friction");
        let layer = doc.get_page(p).get_layer(l);
        render_friction_and_recs(&layer, &fonts, data);
        footer(&layer, &fonts, data, page_no);
    }

    let bytes = doc
        .save_to_bytes()
        .map_err(|e| AppError::Internal(format!("pdf save: {e}")))?;
    Ok(bytes)
}

struct Fonts {
    regular: IndirectFontRef,
    bold: IndirectFontRef,
    oblique: IndirectFontRef,
}

// ══════════════════════════════════════════════════════════════════════
// Page renderers
// ══════════════════════════════════════════════════════════════════════

fn render_cover(layer: &PdfLayerReference, f: &Fonts, data: &ReportData, _page_no: usize) {
    // Top eyebrow
    text_at(
        layer,
        &f.bold,
        MARGIN_L,
        TOP,
        9.0,
        "GALACHA  ·  INTELLIGENCE REPORT",
        C_GLOW,
    );

    // Hairline under eyebrow
    hline(layer, MARGIN_L, TOP - 3.0, MARGIN_L + CONTENT_W, 0.4, C_HAIR);

    // Big project name
    text_at(layer, &f.bold, MARGIN_L, TOP - 18.0, 36.0, &data.project_name, C_INK);

    // Period subtitle
    let period_label = format!(
        "Last {} days  ·  generated {}",
        data.period_days,
        data.generated_at.format("%-d %B %Y")
    );
    text_at(layer, &f.regular, MARGIN_L, TOP - 27.0, 12.0, &period_label, C_MUTED);

    // ── KPI strip ──
    let strip_y = TOP - 50.0;
    let strip_h = 28.0;
    let cards = 4;
    let gap = 4.0;
    let card_w = (CONTENT_W - gap * (cards as f64 - 1.0)) / cards as f64;

    let kpis = [
        ("Classified sessions", fmt_n(data.sessions_classified), C_GLOW),
        ("Unique buckets", fmt_n(data.unique_buckets), (0.23, 0.51, 0.96)),
        ("Avg value", fmt_pct(data.avg_value), C_OK),
        ("Avg friction", fmt_pct(data.avg_friction), C_WARN),
    ];
    for (i, (label, value, accent)) in kpis.iter().enumerate() {
        let x = MARGIN_L + (card_w + gap) * i as f64;
        box_at(layer, x, strip_y - strip_h, card_w, strip_h, None, Some((C_HAIR, 0.4)));
        // accent dot
        rect_filled(layer, x + 4.0, strip_y - 5.5, 2.0, 2.0, *accent);
        text_at(layer, &f.regular, x + 8.0, strip_y - 5.5, 8.0, label, C_MUTED);
        text_at(layer, &f.bold, x + 4.0, strip_y - 18.0, 22.0, value, C_INK);
    }

    // ── Sessions per day chart ──
    let chart_y_top = TOP - 95.0;
    let chart_h = 70.0;
    section_title(layer, &f.bold, MARGIN_L, chart_y_top, "Sessions per day");
    sparkbars(
        layer,
        MARGIN_L,
        chart_y_top - 5.0 - chart_h,
        CONTENT_W,
        chart_h,
        &data.sessions_per_day,
        C_GLOW,
        f,
    );

    // ── About line ──
    let about_y = chart_y_top - 5.0 - chart_h - 14.0;
    text_at(
        layer,
        &f.oblique,
        MARGIN_L,
        about_y,
        9.5,
        "An automated read of how your users behaved this period — friction patterns,",
        C_MUTED,
    );
    text_at(
        layer,
        &f.oblique,
        MARGIN_L,
        about_y - 4.5,
        9.5,
        "outcome distribution, and what to fix next.",
        C_MUTED,
    );
}

fn render_summary(layer: &PdfLayerReference, f: &Fonts, data: &ReportData) {
    // Title
    section_title(layer, &f.bold, MARGIN_L, TOP, "Executive summary");
    let mut y = TOP - 8.0;
    let summary = build_summary(data);
    for line in wrap_text(&summary, 95) {
        text_at(layer, &f.regular, MARGIN_L, y, 11.0, &line, C_INK);
        y -= 5.0;
    }

    // LLM coverage subline
    let cov = if data.bucket_count > 0 {
        100.0 * data.llm_covered_buckets as f64 / data.bucket_count as f64
    } else {
        0.0
    };
    text_at(
        layer,
        &f.oblique,
        MARGIN_L,
        y - 3.0,
        9.0,
        &format!(
            "AI narratives cover {} of {} buckets ({:.0}%).",
            data.llm_covered_buckets, data.bucket_count, cov
        ),
        C_MUTED,
    );

    // ── Intent × Outcome distribution ──
    let block_y = y - 18.0;
    section_title(layer, &f.bold, MARGIN_L, block_y, "Intent × outcome distribution");

    if data.intent_outcome.is_empty() {
        text_at(layer, &f.oblique, MARGIN_L, block_y - 8.0, 10.0, "No data.", C_MUTED);
    } else {
        // Column layout:
        //   INTENT  (col1 → col2)    68 mm
        //   OUTCOME (col2 → bar_x)   48 mm
        //   BAR     (bar_x → count_x) 30 mm  ← never reaches count
        //   COUNT   (count_x → right) 28 mm  ← right-aligned
        let mut row_y = block_y - 10.0;
        let col1 = MARGIN_L;
        let col2 = MARGIN_L + 68.0;
        let bar_x = MARGIN_L + 116.0;
        let bar_max = 30.0;
        let count_right = MARGIN_L + CONTENT_W;

        // Headers
        text_at(layer, &f.bold, col1, row_y, 8.5, "INTENT", C_MUTED);
        text_at(layer, &f.bold, col2, row_y, 8.5, "OUTCOME", C_MUTED);
        text_right(layer, &f.bold, count_right, row_y, 8.5, "SESSIONS", C_MUTED);
        row_y -= 3.5;
        hline(layer, col1, row_y, count_right, 0.3, C_HAIR);
        row_y -= 5.5;

        let max_count = data
            .intent_outcome
            .iter()
            .map(|r| r.count)
            .max()
            .unwrap_or(1) as f64;
        for (i, r) in data.intent_outcome.iter().take(14).enumerate() {
            if i % 2 == 0 {
                rect_filled(
                    layer,
                    col1 - 1.0,
                    row_y - 4.5,
                    CONTENT_W + 2.0,
                    7.0,
                    (0.97, 0.97, 0.98),
                );
            }
            text_at(
                layer,
                &f.regular,
                col1,
                row_y,
                9.5,
                &clamp(&r.intent, 24),
                C_INK,
            );
            text_at(
                layer,
                &f.regular,
                col2,
                row_y,
                9.5,
                &clamp(&r.outcome.replace('_', " "), 16),
                outcome_color(&r.outcome),
            );
            // Mini bar — bounded so it never touches the count column
            let bar_w = (r.count as f64 / max_count) * bar_max;
            rect_filled(layer, bar_x, row_y - 1.5, bar_max, 2.0, (0.95, 0.95, 0.97));
            rect_filled(layer, bar_x, row_y - 1.5, bar_w, 2.0, C_GLOW);
            // Count — right-aligned with a gap after bar end
            text_right(
                layer,
                &f.bold,
                count_right,
                row_y,
                9.5,
                &fmt_n(r.count),
                C_INK,
            );
            row_y -= 7.0;
        }
    }
}

fn render_buckets_page(
    layer: &PdfLayerReference,
    f: &Fonts,
    buckets: &[&BucketRow],
    start_idx: usize,
    is_first: bool,
) {
    let mut y = TOP;
    if is_first {
        section_title(layer, &f.bold, MARGIN_L, y, "Top behaviour patterns");
        text_at(
            layer,
            &f.regular,
            MARGIN_L,
            y - 6.0,
            9.5,
            "Sessions grouped by intent · outcome · device · network. Ranked by frequency × value.",
            C_MUTED,
        );
        y -= 17.0;
    } else {
        section_title(layer, &f.bold, MARGIN_L, y, "Top behaviour patterns (continued)");
        y -= 11.0;
    }

    let card_h = 78.0;
    let card_gap = 6.0;

    for (offset, b) in buckets.iter().enumerate() {
        let card_y_top = y - (card_h + card_gap) * offset as f64;
        let card_y_bot = card_y_top - card_h;
        if card_y_bot < BOTTOM + 6.0 {
            break;
        }
        render_bucket_card(layer, f, b, start_idx + offset, MARGIN_L, card_y_top, CONTENT_W, card_h);
    }
}

fn render_bucket_card(
    layer: &PdfLayerReference,
    f: &Fonts,
    b: &BucketRow,
    rank: usize,
    x: f64,
    y_top: f64,
    w: f64,
    h: f64,
) {
    // Outer card
    box_at(layer, x, y_top - h, w, h, None, Some((C_HAIR, 0.5)));

    // ── Row 1: rank + intent + chip  |  sessions (right) ──
    //
    // The full width is split 60/40. Intent is clamped so it can never
    // bleed into the right-side count. Chip is drawn at a fixed x
    // position after the intent text.
    let inner_l = x + 5.0;
    let inner_r = x + w - 5.0;
    let right_col_w = 48.0; // reserved for "N sessions" count

    // Rank
    text_at(
        layer,
        &f.bold,
        inner_l,
        y_top - 8.0,
        12.0,
        &format!("#{:02}", rank),
        C_FAINT,
    );

    // Intent (bold 13pt) — clamped to 22 chars to keep the row tidy.
    let intent_display = clamp(&b.intent, 22);
    text_at(layer, &f.bold, inner_l + 12.0, y_top - 8.0, 13.0, &intent_display, C_INK);

    // Outcome chip immediately after the intent, with a safety clamp
    // so it never crosses into the right count column.
    let outcome_label = b.outcome.replace('_', " ").to_uppercase();
    let intent_w = measure(&intent_display, 13.0);
    let chip_w = (measure(&outcome_label, 8.0) + 6.0).min(36.0);
    let chip_color = outcome_color(&b.outcome);
    let chip_x_raw = inner_l + 12.0 + intent_w + 4.0;
    let chip_x_max = inner_r - right_col_w - chip_w - 6.0;
    let chip_x = chip_x_raw.min(chip_x_max);
    box_at(
        layer,
        chip_x,
        y_top - 11.0,
        chip_w,
        6.0,
        Some(tint(chip_color, 0.10)),
        Some((chip_color, 0.4)),
    );
    text_at(
        layer,
        &f.bold,
        chip_x + 3.0,
        y_top - 9.5,
        7.0,
        &outcome_label,
        chip_color,
    );

    // Sample size — right-aligned, bold
    text_right(
        layer,
        &f.bold,
        inner_r,
        y_top - 8.0,
        12.0,
        &format!("{} sessions", fmt_n(b.sample_size)),
        C_INK,
    );

    // ── Row 2: device · network (left)  |  V / F scores (right) ──
    let meta_text = format!("{} · {}", b.device_class, b.network_quality);
    text_at(
        layer,
        &f.regular,
        inner_l + 12.0,
        y_top - 15.0,
        8.5,
        &clamp(&meta_text, 30),
        C_MUTED,
    );
    let scores = format!(
        "V {}   F {}",
        fmt_pct(b.avg_value),
        fmt_pct(b.avg_friction)
    );
    text_right(
        layer,
        &f.regular,
        inner_r,
        y_top - 15.0,
        8.5,
        &scores,
        C_MUTED,
    );

    // Hairline separator
    hline(layer, inner_l, y_top - 19.0, inner_r, 0.3, C_HAIR);

    // ── Narrative / Likely cause / Recommended action ──
    let mut ny = y_top - 25.0;

    if let Some(n) = &b.llm_narrative {
        for line in wrap_text(n, 92).into_iter().take(3) {
            text_at(layer, &f.regular, inner_l, ny, 9.5, &line, C_INK);
            ny -= 4.4;
        }
    } else {
        text_at(
            layer,
            &f.oblique,
            inner_l,
            ny,
            9.0,
            "(no AI narrative cached for this bucket yet)",
            C_FAINT,
        );
        ny -= 4.4;
    }

    if let Some(h) = &b.llm_hypothesis {
        if !h.is_empty() {
            ny -= 1.5;
            text_at(layer, &f.bold, inner_l, ny, 7.5, "LIKELY CAUSE", C_MUTED);
            ny -= 4.0;
            for line in wrap_text(h, 98).into_iter().take(2) {
                text_at(layer, &f.regular, inner_l, ny, 8.8, &line, C_MUTED);
                ny -= 3.8;
            }
        }
    }

    if let Some(fix) = &b.llm_recommended_fix {
        if !fix.is_empty() {
            ny -= 1.5;
            text_at(layer, &f.bold, inner_l, ny, 7.5, "RECOMMENDED ACTION", C_GLOW);
            ny -= 4.0;
            for line in wrap_text(fix, 98).into_iter().take(2) {
                text_at(layer, &f.regular, inner_l, ny, 8.8, &line, C_INK);
                ny -= 3.8;
            }
        }
    }

    // Footer of card — fingerprint only (scores moved up to row 2)
    let foot_y = y_top - h + 4.0;
    text_right(
        layer,
        &f.regular,
        inner_r,
        foot_y,
        7.0,
        &b.fingerprint,
        C_FAINT,
    );
}

/// Truncate a string to `max` characters with an ellipsis, counting
/// chars (not bytes) so multi-byte glyphs survive.
fn clamp(s: &str, max: usize) -> String {
    if s.chars().count() <= max {
        s.to_string()
    } else {
        let mut out: String = s.chars().take(max.saturating_sub(1)).collect();
        out.push('…');
        out
    }
}

fn render_analytics(layer: &PdfLayerReference, f: &Fonts, data: &ReportData) {
    // Title
    section_title(layer, &f.bold, MARGIN_L, TOP, "Analytics snapshot");
    text_at(
        layer,
        &f.regular,
        MARGIN_L,
        TOP - 6.0,
        9.5,
        "Traffic health + engagement + Web Vitals for the same period.",
        C_MUTED,
    );

    // ── KPI strip: Visitors · Events · Avg Duration · Bounce rate ──
    let strip_y = TOP - 18.0;
    let strip_h = 26.0;
    let cards = 4;
    let gap = 4.0;
    let card_w = (CONTENT_W - gap * (cards as f64 - 1.0)) / cards as f64;

    let kpis = [
        ("Unique visitors", fmt_n(data.unique_visitors), C_GLOW),
        ("Events", fmt_n(data.total_events), (0.23, 0.51, 0.96)),
        ("Avg duration", fmt_duration_ms(data.avg_duration_ms), C_OK),
        ("Bounce rate", fmt_pct(data.bounce_rate), C_WARN),
    ];
    for (i, (label, value, accent)) in kpis.iter().enumerate() {
        let x = MARGIN_L + (card_w + gap) * i as f64;
        box_at(layer, x, strip_y - strip_h, card_w, strip_h, None, Some((C_HAIR, 0.4)));
        rect_filled(layer, x + 4.0, strip_y - 5.5, 2.0, 2.0, *accent);
        text_at(layer, &f.regular, x + 8.0, strip_y - 5.5, 8.0, label, C_MUTED);
        text_at(layer, &f.bold, x + 4.0, strip_y - 17.0, 20.0, value, C_INK);
    }

    // ── Core Web Vitals (optional, if we have any) ──
    let vitals_y = strip_y - strip_h - 10.0;
    let has_vitals = data.avg_lcp_ms.is_some() || data.avg_cls.is_some() || data.avg_ttfb_ms.is_some();
    if has_vitals {
        section_title(layer, &f.bold, MARGIN_L, vitals_y, "Core Web Vitals (averages)");
        let mut vx = MARGIN_L;
        let vw = (CONTENT_W - gap * 2.0) / 3.0;
        let mut v_entries: Vec<(&str, String, (f64, f64, f64))> = Vec::new();
        if let Some(v) = data.avg_lcp_ms {
            let col = if v < 2500.0 { C_OK } else if v < 4000.0 { C_WARN } else { C_BAD };
            v_entries.push(("LCP", format!("{:.0} ms", v), col));
        }
        if let Some(v) = data.avg_ttfb_ms {
            let col = if v < 800.0 { C_OK } else if v < 1800.0 { C_WARN } else { C_BAD };
            v_entries.push(("TTFB", format!("{:.0} ms", v), col));
        }
        if let Some(v) = data.avg_cls {
            let col = if v < 0.1 { C_OK } else if v < 0.25 { C_WARN } else { C_BAD };
            v_entries.push(("CLS", format!("{:.2}", v), col));
        }
        let vy = vitals_y - 6.0;
        for (label, value, col) in v_entries.iter() {
            box_at(layer, vx, vy - 18.0, vw, 18.0, None, Some((C_HAIR, 0.4)));
            text_at(layer, &f.regular, vx + 4.0, vy - 5.5, 8.0, label, C_MUTED);
            text_at(layer, &f.bold, vx + 4.0, vy - 13.5, 14.0, value, *col);
            vx += vw + gap;
        }
    }

    // ── Two-column block: Browser mix (left) + OS mix (right) ──
    let block_top = if has_vitals { vitals_y - 32.0 } else { vitals_y - 2.0 };
    let col_w = (CONTENT_W - 8.0) / 2.0;

    // Browser
    section_title(layer, &f.bold, MARGIN_L, block_top, "Browser mix");
    render_bar_list(
        layer,
        f,
        MARGIN_L,
        block_top - 6.0,
        col_w,
        &data.browser_mix,
        C_GLOW,
        6,
    );

    // OS
    let os_x = MARGIN_L + col_w + 8.0;
    section_title(layer, &f.bold, os_x, block_top, "Operating system");
    render_bar_list(
        layer,
        f,
        os_x,
        block_top - 6.0,
        col_w,
        &data.os_mix,
        (0.23, 0.51, 0.96),
        6,
    );

    // ── Two-column block: Top pages (left) + Top referrers (right) ──
    let pages_top = block_top - 66.0;

    section_title(layer, &f.bold, MARGIN_L, pages_top, "Top pages");
    render_bar_list(
        layer,
        f,
        MARGIN_L,
        pages_top - 6.0,
        col_w,
        &data
            .top_pages
            .iter()
            .map(|(u, c)| (clamp(&shorten_url(u), 34), *c))
            .collect::<Vec<_>>(),
        C_OK,
        8,
    );

    section_title(layer, &f.bold, os_x, pages_top, "Top referrers");
    render_bar_list(
        layer,
        f,
        os_x,
        pages_top - 6.0,
        col_w,
        &data.top_referrers,
        C_WARN,
        8,
    );
}

/// Reusable horizontal bar list with right-aligned count.
fn render_bar_list(
    layer: &PdfLayerReference,
    f: &Fonts,
    x: f64,
    y_top: f64,
    w: f64,
    rows: &[(String, i64)],
    color: (f64, f64, f64),
    max_rows: usize,
) {
    if rows.is_empty() {
        text_at(
            layer,
            &f.oblique,
            x,
            y_top - 4.0,
            9.0,
            "No data.",
            C_FAINT,
        );
        return;
    }
    let max_count = rows.iter().map(|(_, c)| *c).max().unwrap_or(1) as f64;
    let mut y = y_top - 4.0;
    let label_w = w * 0.40;
    let bar_w_max = w * 0.40;
    let count_w = w * 0.20;
    for (label, count) in rows.iter().take(max_rows) {
        text_at(layer, &f.regular, x, y, 9.0, &clamp(label, 22), C_INK);
        let bx = x + label_w;
        let bw = (*count as f64 / max_count) * bar_w_max;
        rect_filled(layer, bx, y - 2.0, bar_w_max, 2.5, (0.95, 0.95, 0.97));
        rect_filled(layer, bx, y - 2.0, bw, 2.5, color);
        text_right(
            layer,
            &f.bold,
            x + label_w + bar_w_max + count_w,
            y,
            9.0,
            &fmt_n(*count),
            C_INK,
        );
        y -= 6.5;
    }
}

fn shorten_url(u: &str) -> String {
    // Strip scheme + host if present → keep path for readability.
    if let Some(idx) = u.find("://") {
        let rest = &u[idx + 3..];
        if let Some(slash) = rest.find('/') {
            return rest[slash..].to_string();
        }
        return rest.to_string();
    }
    u.to_string()
}

fn fmt_duration_ms(ms: i64) -> String {
    if ms <= 0 {
        return "—".to_string();
    }
    let s = ms / 1000;
    let m = s / 60;
    if m > 0 {
        format!("{}m {}s", m, s % 60)
    } else {
        format!("{}s", s)
    }
}

fn render_friction_and_recs(layer: &PdfLayerReference, f: &Fonts, data: &ReportData) {
    // Top friction signals
    section_title(layer, &f.bold, MARGIN_L, TOP, "Top friction signals");
    text_at(
        layer,
        &f.regular,
        MARGIN_L,
        TOP - 6.0,
        9.5,
        "Real failure modes only — idle time and tab-switching are excluded.",
        C_MUTED,
    );

    let mut y = TOP - 18.0;
    if data.top_friction.is_empty() {
        text_at(
            layer,
            &f.oblique,
            MARGIN_L,
            y,
            10.0,
            "No friction signals detected during this period — clean experience.",
            C_OK,
        );
    } else {
        let max_count = data
            .top_friction
            .iter()
            .map(|(_, c)| *c)
            .max()
            .unwrap_or(1) as f64;
        for (tag, count) in data.top_friction.iter().take(10) {
            // Tag label
            text_at(layer, &f.regular, MARGIN_L, y, 10.0, tag, C_INK);
            // Bar
            let bar_max = 100.0;
            let bar_w = (*count as f64 / max_count) * bar_max;
            rect_filled(layer, MARGIN_L + 70.0, y - 2.0, bar_max, 2.5, (0.95, 0.95, 0.97));
            rect_filled(layer, MARGIN_L + 70.0, y - 2.0, bar_w, 2.5, C_WARN);
            // Count
            text_right(
                layer,
                &f.bold,
                MARGIN_L + CONTENT_W,
                y,
                10.0,
                &fmt_n(*count),
                C_INK,
            );
            y -= 7.0;
        }
    }

    // Device mix
    let dev_y = y - 12.0;
    section_title(layer, &f.bold, MARGIN_L, dev_y, "Device mix");
    let mut dy = dev_y - 9.0;
    let total_dev: i64 = data.device_mix.iter().map(|(_, n)| n).sum::<i64>().max(1);
    for (name, n) in data.device_mix.iter() {
        let pct = (*n as f64 / total_dev as f64) * 100.0;
        text_at(layer, &f.regular, MARGIN_L, dy, 10.0, name, C_INK);
        rect_filled(layer, MARGIN_L + 30.0, dy - 2.0, 100.0, 2.5, (0.95, 0.95, 0.97));
        rect_filled(layer, MARGIN_L + 30.0, dy - 2.0, pct, 2.5, C_GLOW);
        text_right(
            layer,
            &f.bold,
            MARGIN_L + CONTENT_W,
            dy,
            10.0,
            &format!("{}  ({:.0}%)", fmt_n(*n), pct),
            C_INK,
        );
        dy -= 6.5;
    }

    // Top countries
    let geo_y = dy - 12.0;
    section_title(layer, &f.bold, MARGIN_L, geo_y, "Top countries");
    let mut gy = geo_y - 9.0;
    let max_country = data
        .top_countries
        .iter()
        .map(|(_, c)| *c)
        .max()
        .unwrap_or(1) as f64;
    for (name, n) in data.top_countries.iter().take(7) {
        text_at(layer, &f.regular, MARGIN_L, gy, 10.0, name, C_INK);
        let bar_w = (*n as f64 / max_country) * 100.0;
        rect_filled(layer, MARGIN_L + 60.0, gy - 2.0, 100.0, 2.5, (0.95, 0.95, 0.97));
        rect_filled(layer, MARGIN_L + 60.0, gy - 2.0, bar_w, 2.5, (0.23, 0.51, 0.96));
        text_right(layer, &f.bold, MARGIN_L + CONTENT_W, gy, 10.0, &fmt_n(*n), C_INK);
        gy -= 6.5;
    }

    // Recommended actions block
    let rec_y = gy - 14.0;
    section_title(layer, &f.bold, MARGIN_L, rec_y, "Recommended actions");
    let mut ry = rec_y - 9.0;
    let mut count = 0;
    for b in data.top_buckets.iter() {
        if let Some(fix) = &b.llm_recommended_fix {
            if fix.is_empty() {
                continue;
            }
            count += 1;
            let header = format!("{}.  {}  →  {}", count, b.intent, b.outcome.replace('_', " "));
            text_at(layer, &f.bold, MARGIN_L, ry, 10.0, &header, C_INK);
            ry -= 4.5;
            for line in wrap_text(fix, 100).into_iter().take(2) {
                text_at(layer, &f.regular, MARGIN_L + 6.0, ry, 9.5, &line, C_MUTED);
                ry -= 4.5;
            }
            ry -= 1.5;
            if count >= 5 || ry < BOTTOM + 12.0 {
                break;
            }
        }
    }
    if count == 0 {
        text_at(
            layer,
            &f.oblique,
            MARGIN_L,
            ry,
            10.0,
            "No AI recommendations available — buckets need narratives generated.",
            C_FAINT,
        );
    }
}

// ══════════════════════════════════════════════════════════════════════
// Drawing primitives
// ══════════════════════════════════════════════════════════════════════

fn rgb(c: (f64, f64, f64)) -> Color {
    Color::Rgb(Rgb::new(c.0 as f32, c.1 as f32, c.2 as f32, None))
}

fn mm(v: f64) -> Mm {
    Mm(v as f32)
}

fn text_at(
    layer: &PdfLayerReference,
    font: &IndirectFontRef,
    x: f64,
    y: f64,
    size: f64,
    text: &str,
    color: (f64, f64, f64),
) {
    layer.set_fill_color(rgb(color));
    layer.use_text(text, size as f32, mm(x), mm(y), font);
}

fn text_right(
    layer: &PdfLayerReference,
    font: &IndirectFontRef,
    x_right: f64,
    y: f64,
    size: f64,
    text: &str,
    color: (f64, f64, f64),
) {
    let w = measure(text, size);
    text_at(layer, font, x_right - w, y, size, text, color);
}

fn measure(text: &str, size: f64) -> f64 {
    // Built-in Helvetica char width approximation. We don't have AFM
    // tables here, so use a coarse 0.50× heuristic that's close enough
    // for right-alignment (off by a few mm at most for short labels).
    text.chars().count() as f64 * size * 0.48 / 2.83464567
}

fn hline(layer: &PdfLayerReference, x1: f64, y: f64, x2: f64, weight: f64, color: (f64, f64, f64)) {
    layer.set_outline_color(rgb(color));
    layer.set_outline_thickness(weight as f32);
    let line = Line {
        points: vec![
            (Point::new(mm(x1), mm(y)), false),
            (Point::new(mm(x2), mm(y)), false),
        ],
        is_closed: false,
    };
    layer.add_line(line);
}

fn rect_filled(layer: &PdfLayerReference, x: f64, y: f64, w: f64, h: f64, color: (f64, f64, f64)) {
    layer.set_fill_color(rgb(color));
    let r = Rect::new(mm(x), mm(y), mm(x + w), mm(y + h)).with_mode(PaintMode::Fill);
    layer.add_rect(r);
}

fn box_at(
    layer: &PdfLayerReference,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    fill: Option<(f64, f64, f64)>,
    stroke: Option<((f64, f64, f64), f64)>,
) {
    // Filled background first, so the stroke draws on top.
    if let Some(c) = fill {
        rect_filled(layer, x, y, w, h, c);
    }
    if let Some((c, weight)) = stroke {
        layer.set_outline_color(rgb(c));
        layer.set_outline_thickness(weight as f32);
        let line = Line {
            points: vec![
                (Point::new(mm(x), mm(y)), false),
                (Point::new(mm(x + w), mm(y)), false),
                (Point::new(mm(x + w), mm(y + h)), false),
                (Point::new(mm(x), mm(y + h)), false),
            ],
            is_closed: true,
        };
        layer.add_line(line);
    }
}

fn section_title(layer: &PdfLayerReference, font: &IndirectFontRef, x: f64, y: f64, label: &str) {
    text_at(layer, font, x, y, 10.0, &label.to_uppercase(), C_INK);
    hline(layer, x, y - 1.5, x + CONTENT_W, 0.4, C_HAIR);
}

fn footer(layer: &PdfLayerReference, f: &Fonts, data: &ReportData, page_no: usize) {
    let y = MARGIN_B - 8.0;
    hline(layer, MARGIN_L, y + 4.0, MARGIN_L + CONTENT_W, 0.3, C_HAIR);
    text_at(
        layer,
        &f.regular,
        MARGIN_L,
        y,
        7.5,
        &format!(
            "{}  ·  Galacha Intelligence Report  ·  {}",
            data.project_name,
            data.generated_at.format("%Y-%m-%d")
        ),
        C_FAINT,
    );
    text_right(
        layer,
        &f.regular,
        MARGIN_L + CONTENT_W,
        y,
        7.5,
        &format!("Page {}", page_no),
        C_FAINT,
    );
}

// ── Sparkline / sparkbars ──
fn sparkbars(
    layer: &PdfLayerReference,
    x: f64,
    y_bottom: f64,
    w: f64,
    h: f64,
    data: &[(String, i64)],
    color: (f64, f64, f64),
    f: &Fonts,
) {
    if data.is_empty() {
        text_at(layer, &f.oblique, x, y_bottom + h / 2.0, 10.0, "No data.", C_FAINT);
        return;
    }
    // Plot area inside (label space at bottom).
    let label_h = 6.0;
    let plot_h = h - label_h - 4.0;
    let max = data.iter().map(|(_, c)| *c).max().unwrap_or(1).max(1) as f64;

    // Y baseline
    hline(layer, x, y_bottom + label_h, x + w, 0.3, C_HAIR);

    // Bars
    let n = data.len() as f64;
    let bar_gap = 1.5;
    let bar_w = ((w - bar_gap * (n - 1.0)) / n).max(1.0);
    for (i, (_, count)) in data.iter().enumerate() {
        let bar_x = x + (bar_w + bar_gap) * i as f64;
        let bar_h = (*count as f64 / max) * plot_h;
        rect_filled(layer, bar_x, y_bottom + label_h, bar_w, bar_h, color);
    }

    // Sparse labels — first / middle / last
    let label_indices = [0usize, data.len() / 2, data.len() - 1];
    for idx in label_indices {
        if let Some((label, _)) = data.get(idx) {
            let lx = x + (bar_w + bar_gap) * idx as f64;
            text_at(layer, &f.regular, lx, y_bottom, 7.5, label, C_FAINT);
        }
    }

    // Max value annotation top-right
    text_right(
        layer,
        &f.bold,
        x + w,
        y_bottom + label_h + plot_h + 1.0,
        8.5,
        &format!("peak {}", fmt_n(max as i64)),
        C_MUTED,
    );
}

// ══════════════════════════════════════════════════════════════════════
// Helpers
// ══════════════════════════════════════════════════════════════════════

fn fmt_n(n: i64) -> String {
    if n >= 1_000_000 {
        format!("{:.1}M", n as f64 / 1_000_000.0)
    } else if n >= 1_000 {
        format!("{:.1}K", n as f64 / 1_000.0)
    } else {
        n.to_string()
    }
}

fn fmt_pct(n: f32) -> String {
    format!("{:.0}%", n * 100.0)
}

fn outcome_color(o: &str) -> (f64, f64, f64) {
    match o {
        "success" => C_OK,
        "rage_abandon" | "technical_failure" => C_BAD,
        "dropoff" => C_WARN,
        "in_progress" => (0.23, 0.51, 0.96),
        _ => C_MUTED,
    }
}

fn tint(c: (f64, f64, f64), alpha: f64) -> (f64, f64, f64) {
    let (r, g, b) = c;
    (
        r * alpha + (1.0 - alpha),
        g * alpha + (1.0 - alpha),
        b * alpha + (1.0 - alpha),
    )
}

/// Word-wrap a string into lines of at most `max_chars` characters,
/// breaking on whitespace. Keeps it simple — good enough for narrative
/// text in fixed-width Helvetica.
fn wrap_text(text: &str, max_chars: usize) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    let mut current = String::new();
    for word in text.split_whitespace() {
        if current.is_empty() {
            current.push_str(word);
        } else if current.chars().count() + 1 + word.chars().count() <= max_chars {
            current.push(' ');
            current.push_str(word);
        } else {
            lines.push(std::mem::take(&mut current));
            current.push_str(word);
        }
    }
    if !current.is_empty() {
        lines.push(current);
    }
    lines
}

fn build_summary(d: &ReportData) -> String {
    if d.sessions_classified == 0 {
        return "No classified sessions in this period yet. Once your users start interacting with the app the report will populate automatically.".to_string();
    }

    let mut parts: Vec<String> = Vec::new();
    parts.push(format!(
        "Across {} classified sessions over the last {} days, Galacha identified {} distinct behaviour patterns. \
         Average business value score is {} and average friction score is {}.",
        fmt_n(d.sessions_classified),
        d.period_days,
        fmt_n(d.unique_buckets),
        fmt_pct(d.avg_value),
        fmt_pct(d.avg_friction),
    ));

    if let Some(top) = d.top_buckets.first() {
        let outcome = top.outcome.replace('_', " ");
        let mut sentence = format!(
            "The largest pattern is \"{}\" ending in {} on {}, accounting for {} sessions.",
            top.intent,
            outcome,
            top.device_class,
            fmt_n(top.sample_size),
        );
        if let Some(fix) = &top.llm_recommended_fix {
            if !fix.is_empty() {
                sentence.push_str(&format!(" Recommended action: {fix}"));
            }
        }
        parts.push(sentence);
    }

    if let Some((tag, count)) = d.top_friction.first() {
        parts.push(format!(
            "The most common friction signal is `{}`, observed in {} sessions.",
            tag,
            fmt_n(*count)
        ));
    } else {
        parts.push(
            "No significant friction signals were detected during this period — the user base is having a smooth experience."
                .to_string(),
        );
    }

    parts.join(" ")
}

// Suppress unused warning for the type alias.
#[allow(dead_code)]
type _Doc = PdfDocumentReference;
