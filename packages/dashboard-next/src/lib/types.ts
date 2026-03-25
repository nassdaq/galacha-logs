export interface User {
  user_id: string;
  email: string;
}

export interface AuthResponse {
  token: string;
  user_id: string;
  email: string;
}

export interface Project {
  id: string;
  name: string;
  api_key: string;
  created_at: string;
  user_id: string;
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
}

export interface Segment {
  id: string;
  session_id: string;
  sequence_num: number;
  start_time: string;
  end_time: string | null;
  storage_path: string;
  event_count: number;
  compressed_size: number;
  created_at: string;
}

export interface SessionDetail {
  session: Session;
  segments: Segment[];
}

export interface SessionsResponse {
  sessions: Session[];
  total: number;
  total_events: number;
  page: number;
  limit: number;
}

export interface CreditsResponse {
  credits: number;
  remaining: number;
  used: number;
  plan: string;
  reset_date: string;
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

/** Discriminate rrweb events (numeric type) from custom events (string type) */
export function isRrwebEvent(e: unknown): boolean {
  return typeof e === "object" && e !== null && typeof (e as Record<string, unknown>).type === "number";
}
