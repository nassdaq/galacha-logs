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
  page: number;
  limit: number;
}

export interface CreditsResponse {
  credits: number;
  remaining: number;
}

export interface ApiError {
  error: string;
  message?: string;
}

/** Discriminate rrweb events (numeric type) from custom events (string type) */
export function isRrwebEvent(e: unknown): boolean {
  return typeof e === "object" && e !== null && typeof (e as Record<string, unknown>).type === "number";
}
