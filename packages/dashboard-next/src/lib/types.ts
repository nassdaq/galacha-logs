export interface User {
  user_id: string;
  email: string;
}

export interface AuthResponse {
  token: string;
  user_id: string;
  email: string;
}

export type ProjectPlatform = 'web' | 'react-native' | 'flutter' | 'swift' | 'kotlin';

export interface Project {
  id: string;
  name: string;
  api_key: string;
  created_at: string;
  user_id: string;
  platform?: ProjectPlatform;
}

export interface Session {
  id: string;
  project_id: string;
  visitor_id: string;
  user_identifier: string | null;
  start_time: string;
  end_time: string | null;
  segment_count: number;
  total_events: number;
  metadata: Record<string, unknown>;
  created_at: string;
  // Background-rendered HLS replay (null until the renderer service has
  // processed the session). When present, the dashboard plays this instead
  // of reconstructing rrweb client-side.
  replay_video_path?: string | null;
  replay_meta_path?: string | null;
  render_state?: "pending" | "rendering" | "done" | "failed" | null;
  rendered_at?: string | null;
}

export interface ProjectMember {
  id: string;
  project_id: string;
  user_id: string | null;
  email: string;
  role: string;
  invited_at: string;
  accepted_at: string | null;
  github_login: string | null;
}

export interface SessionDetail {
  session: Session;
}

export interface SessionsResponse {
  sessions: Session[];
  total: number;
  total_events: number;
  page: number;
  limit: number;
}

export interface CreditsResponse {
  // Pay-as-you-go breakdown
  granted?: number;    // free/admin-given credits
  purchased?: number;  // paid credits
  total?: number;      // granted + purchased
  // Shared / legacy
  credits: number;     // = total (legacy alias)
  remaining: number;   // = total - used
  used: number;        // total sessions consumed
  plan: string;
  reset_date?: string; // legacy, unused
}

export interface ApiError {
  error: string;
  message?: string;
}

export interface AdminStats {
  users: { total: number; this_month: number; github_users: number; email_users: number };
  projects: { total: number; this_month: number };
  sessions: { total: number; total_events: number; today: number; this_week: number; this_month: number };
  storage: { total_segments: number; total_compressed_bytes: number };
  credits: { total_used: number; users_at_limit: number };
  top_projects: Array<{ name: string; owner_email: string; session_count: number; event_count: number }>;
  recent_users: Array<{ id: string; email: string; display_name: string | null; avatar_url: string | null; plan: string; created_at: string; project_count: number; session_count: number }>;
  sessions_per_day: Array<{ date: string; count: number }>;
  geo_breakdown: Array<{ country: string; country_code: string | null; count: number }>;
  device_breakdown: Array<{ device_type: string; count: number }>;
}

export interface ProjectAnalytics {
  sessions_per_day: Array<{ date: string; count: number }>;
  device_breakdown: Array<{ name: string; count: number }>;
  connection_breakdown: Array<{ name: string; count: number }>;
  browser_breakdown: Array<{ name: string; count: number }>;
  os_breakdown: Array<{ name: string; count: number }>;
  geo_breakdown: Array<{ country: string; country_code: string | null; city: string | null; count: number }>;
  screen_breakdown: Array<{ name: string; count: number }>;
  referrer_breakdown: Array<{ name: string; count: number }>;
  language_breakdown: Array<{ name: string; count: number }>;
  color_scheme_breakdown: Array<{ name: string; count: number }>;
  peak_hours: Array<{ hour: number; count: number }>;
  top_pages: Array<{ name: string; count: number }>;
  day_of_week: Array<{ name: string; count: number }>;
  session_depth: Array<{ name: string; count: number }>;
  new_vs_returning: Array<{ name: string; count: number }>;
  totals: {
    sessions: number;
    events: number;
    avg_duration_ms: number;
    avg_events_per_session: number;
    bounce_rate: number;
    unique_visitors: number;
    return_visitor_rate: number;
    avg_session_depth: number;
    error_rate: number;
    first_interaction_ms: number;
    avg_data_transfer_kb: number;
  };
}

/** Discriminate rrweb events (numeric type) from custom events (string type) */
export function isRrwebEvent(e: unknown): boolean {
  return typeof e === "object" && e !== null && typeof (e as Record<string, unknown>).type === "number";
}

// ═══════════════════════════════════════════════════════════════════
// Intelligence (session understanding layer)
// ═══════════════════════════════════════════════════════════════════

export type IntentKind = "configured" | "generic" | "unknown";

export type Outcome =
  | "success"
  | "dropoff"
  | "technical_failure"
  | "rage_abandon"
  | "bounce"
  | "in_progress";

export type JourneyStage =
  | "landed"
  | "explored"
  | "engaged"
  | "converted"
  | "abandoned";

export interface UnderstandingRow {
  session_id: string;
  intent_label: string;
  intent_kind: IntentKind;
  outcome: Outcome;
  journey_stage: JourneyStage;
  value_score: number;
  friction_score: number;
  friction_tags: string[];
  bucket_fingerprint: string;
  bucket_label: string;
  narrative: string;
  computed_at: string;
}

export interface BucketRow {
  bucket_fingerprint: string;
  bucket_label: string;
  intent_label: string;
  outcome: Outcome;
  device_class: string;
  network_quality: string;
  sample_size: number;
  avg_value_score: number;
  avg_friction_score: number;
  representative_session_id: string | null;
  llm_narrative: string | null;
  llm_hypothesis: string | null;
  llm_recommended_fix: string | null;
  llm_model: string | null;
  llm_generated_at: string | null;
  first_seen_at: string;
  last_seen_at: string;
}

export interface IntelligenceOverview {
  totals: {
    sessions_classified: number;
    unique_buckets: number;
    avg_friction_score: number | null;
    avg_value_score: number | null;
  };
  by_intent_outcome: Array<{ intent_label: string; outcome: Outcome; count: number }>;
  top_friction_tags: Array<{ tag: string; count: number }>;
  bucket_count: number;
  llm_covered_bucket_count: number;
}

export interface BucketDetail {
  bucket: BucketRow;
  sessions: UnderstandingRow[];
}

export interface SessionIntelligence {
  understanding: UnderstandingRow | null;
  features: Record<string, unknown> | null;
  bucket: BucketRow | null;
}

export interface IntentRule {
  name: string;
  url_patterns: string[];
  completion_url_patterns?: string[];
  weight?: number;
}

export interface IntentConfigRow {
  project_id: string;
  rules: IntentRule[] | unknown;
  success_url_patterns: string[] | unknown;
  error_url_patterns: string[] | unknown;
  default_weight: number;
  updated_at: string;
}
