import { getToken, clearAuth } from "./auth";
import type {
  AuthResponse,
  BucketDetail,
  BucketRow,
  IntelligenceOverview,
  IntentConfigRow,
  IntentRule,
  Project,
  ProjectMember,
  ProjectPlatform,
  SessionIntelligence,
  SessionsResponse,
  SessionDetail,
  CreditsResponse,
  AdminStats,
  ProjectAnalytics,
  UnderstandingRow,
} from "./types";

export interface StorageBackendInfo {
  active: string;
  configured: string[];
  minio: {
    endpoint: string | null;
    region: string;
    bucket: string | null;
    access_key_set: boolean;
    secret_key_set: boolean;
  };
  sessions_per_backend: Array<{ storage_backend: string; count: number }>;
}

export interface StorageUpdatePatch {
  active_backend?: string;
  minio_endpoint?: string;
  minio_region?: string;
  minio_access_key?: string;
  minio_secret_key?: string;
  minio_bucket?: string;
}

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  "http://localhost:3001/api/v1";

class ApiClient {
  private async request<T>(
    path: string,
    options: RequestInit = {},
  ): Promise<T> {
    const token = getToken();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(options.headers as Record<string, string>),
    };

    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers,
    });

    if (res.status === 401) {
      clearAuth();
      if (typeof window !== "undefined") {
        window.location.href = "/login";
      }
      throw new Error("Unauthorized");
    }

    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || body.message || `Request failed: ${res.status}`);
    }

    return res.json();
  }

  // Auth
  async login(email: string, password: string): Promise<AuthResponse> {
    return this.request<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  }

  async register(email: string, password: string): Promise<AuthResponse> {
    return this.request<AuthResponse>("/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  }

  // Projects
  async getProjects(): Promise<{ projects: Project[] }> {
    return this.request<{ projects: Project[] }>("/projects");
  }

  async getProjectsSummary(days = 7): Promise<{
    total_sessions: number;
    total_events: number;
    unique_visitors: number;
    avg_duration_ms: number;
    project_count: number;
  }> {
    return this.request(`/projects/summary?days=${days}`);
  }

  async createProject(name: string, platform: ProjectPlatform = 'web'): Promise<{ project: Project }> {
    return this.request<{ project: Project }>("/projects", {
      method: "POST",
      body: JSON.stringify({ name, platform }),
    });
  }

  async deleteProject(projectId: string): Promise<void> {
    await this.request(`/projects/${projectId}`, { method: "DELETE" });
  }

  // GitHub search
  async searchGithubUsers(q: string): Promise<{ login: string; avatar_url: string; html_url: string }[]> {
    return this.request(`/github/search?q=${encodeURIComponent(q)}`);
  }

  // Project analytics
  async getProjectAnalytics(projectId: string, days = 30): Promise<ProjectAnalytics> {
    return this.request<ProjectAnalytics>(`/projects/${projectId}/analytics?days=${days}`);
  }

  // Delete session
  async deleteSession(sessionId: string): Promise<void> {
    await this.request(`/sessions/${sessionId}`, { method: "DELETE" });
  }

  // Team members
  async getProjectMembers(projectId: string): Promise<{ members: ProjectMember[] }> {
    return this.request<{ members: ProjectMember[] }>(`/projects/${projectId}/members`);
  }

  async inviteProjectMember(projectId: string, email: string, role = "viewer", github_login?: string): Promise<{ member: ProjectMember }> {
    return this.request<{ member: ProjectMember }>(`/projects/${projectId}/members`, {
      method: "POST",
      body: JSON.stringify({ email, role, github_login }),
    });
  }

  async removeProjectMember(projectId: string, email: string): Promise<void> {
    await this.request(`/projects/${projectId}/members/${encodeURIComponent(email)}`, {
      method: "DELETE",
    });
  }

  // Notifications
  async getNotifications(): Promise<{ notifications: Array<{ id: string; type: string; message: string; project_id: string | null; read: boolean; created_at: string }>; unread: number }> {
    return this.request("/notifications");
  }

  async markNotificationsRead(): Promise<void> {
    await this.request("/notifications/read", { method: "POST" });
  }

  // Sessions
  async getSessions(
    projectId: string,
    page = 1,
    limit = 20,
    search?: string,
  ): Promise<SessionsResponse> {
    let url = `/sessions?project_id=${projectId}&page=${page}&limit=${limit}`;
    if (search) url += `&search=${encodeURIComponent(search)}`;
    return this.request<SessionsResponse>(url);
  }

  async getSession(id: string): Promise<SessionDetail> {
    return this.request<SessionDetail>(`/sessions/${id}`);
  }

  async getSegmentData(sessionId: string, seq: number): Promise<unknown[]> {
    const token = getToken();
    const res = await fetch(
      `${API_BASE}/sessions/${sessionId}/segments/${seq}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );

    if (!res.ok) {
      throw new Error(`Failed to fetch segment ${seq}: ${res.status}`);
    }

    return res.json();
  }

  /** Batch: fetch ALL segment events in one request with streaming progress.
   *  Uses ReadableStream to track download progress and avoid blocking the main thread
   *  on massive JSON parses. */
  async getAllSegmentData(
    sessionId: string,
    onProgress?: (loaded: number, total: number | null) => void,
  ): Promise<unknown[]> {
    const token = getToken();
    const res = await fetch(
      `${API_BASE}/sessions/${sessionId}/segments`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );

    if (!res.ok) {
      throw new Error(`Failed to fetch segments: ${res.status}`);
    }

    // If no progress callback or no body stream, fall back to simple json()
    if (!onProgress || !res.body) {
      return res.json();
    }

    // Stream the response to track progress
    const contentLength = res.headers.get("content-length");
    const total = contentLength ? parseInt(contentLength, 10) : null;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      onProgress(loaded, total);
    }

    // Concatenate chunks and decode
    const allChunks = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      allChunks.set(chunk, offset);
      offset += chunk.length;
    }

    const text = new TextDecoder().decode(allChunks);
    return JSON.parse(text);
  }

  // Credits
  async getCredits(projectId?: string): Promise<CreditsResponse> {
    const params = projectId ? `?project_id=${projectId}` : "";
    return this.request<CreditsResponse>(`/credits${params}`);
  }

  // Purchase sessions
  async purchaseSessions(body: {
    sessions: number;
    phone: string;
    payment_type?: string;
    email?: string;
    name?: string;
  }): Promise<{
    reference: string;
    status: string;
    amount: number;
    currency: string;
    payment_url?: string;
    payment_qr_code?: string;
  }> {
    return this.request("/credits/purchase", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  // Admin
  async getAdminStats(): Promise<AdminStats> {
    return this.request<AdminStats>("/admin/stats");
  }

  async adminCleanupZombies(): Promise<{ deleted: number; refunded_users: number }> {
    return this.request("/admin/cleanup", { method: "DELETE" });
  }

  async adminSearchUsers(search: string): Promise<{
    users: Array<{
      id: string;
      email: string;
      display_name: string | null;
      avatar_url: string | null;
      plan: string;
      granted: number;
      purchased: number;
      used: number;
      total: number;
      remaining: number;
    }>;
  }> {
    return this.request(`/admin/users?search=${encodeURIComponent(search)}`);
  }

  async adminGrantCreditsAll(amount: number, note?: string): Promise<{
    users_affected: number;
    amount_per_user: number;
    total_granted: number;
    note?: string;
  }> {
    return this.request("/admin/grant-credits-all", {
      method: "POST",
      body: JSON.stringify({ amount, note }),
    });
  }

  async adminGrantCredits(userId: string, amount: number, note?: string): Promise<{
    user_id: string;
    granted_credits: number;
    purchased_credits: number;
    used_total: number;
    total: number;
    remaining: number;
    note?: string;
  }> {
    return this.request("/admin/grant-credits", {
      method: "POST",
      body: JSON.stringify({ user_id: userId, amount, note }),
    });
  }

  async adminRefundOrphanCredits(deleteOrphans = false): Promise<{
    refunds: Array<{ user_id: string; email: string | null; refunded: number }>;
    total_refunded_credits: number;
    users_affected: number;
    orphan_rows_deleted: number;
  }> {
    const qs = deleteOrphans ? "?delete_orphans=true" : "";
    return this.request(`/admin/refund-orphan-credits${qs}`, { method: "POST" });
  }

  async adminGetStorage(): Promise<StorageBackendInfo> {
    return this.request<StorageBackendInfo>("/admin/storage");
  }

  async adminUpdateStorage(patch: StorageUpdatePatch): Promise<StorageBackendInfo> {
    return this.request<StorageBackendInfo>("/admin/storage", {
      method: "PUT",
      body: JSON.stringify(patch),
    });
  }

  // Mobile frames
  async getFrame(sessionId: string, frameRef: string): Promise<Blob> {
    const token = getToken();
    const res = await fetch(`${API_BASE}/sessions/${sessionId}/frames/${frameRef}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`Frame fetch failed: ${res.status}`);
    return res.blob();
  }

  /**
   * Fetch the generated mp4 replay video for a mobile session.
   * First request triggers ffmpeg generation (may take a few seconds).
   * Subsequent requests hit the storage cache.
   * Returns the URL to use in a <video> element (via object URL).
   */
  async getReplayVideo(sessionId: string): Promise<Blob> {
    const token = getToken();
    const res = await fetch(`${API_BASE}/sessions/${sessionId}/replay.mp4`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`Video fetch failed: ${res.status}`);
    return res.blob();
  }

  // Errors
  async getTopErrors(projectId?: string, days = 7): Promise<{
    errors: Array<{ message: string; count: number; last_seen: string; source: string | null; project_name: string | null; project_id: string | null }>;
    total_errors: number;
  }> {
    const params = new URLSearchParams({ days: days.toString() });
    if (projectId) params.set("project_id", projectId);
    return this.request(`/errors?${params}`);
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // Insights (from actual session data)
  // ═══════════════════════════════════════════════════════════════════════════════

  // Session stats overview
  async getSessionStats(projectId: string, days = 7): Promise<{
    total_sessions: number;
    total_events: number;
    avg_duration_ms: number | null;
    avg_events_per_session: number | null;
    unique_visitors: number;
    identified_users: number;
  }> {
    return this.request(`/projects/${projectId}/insights/stats?days=${days}`);
  }

  // Device, browser, OS breakdown
  async getDeviceBreakdown(projectId: string, days = 7): Promise<{
    devices: Array<{ device_type: string | null; count: number; percentage: number }>;
    browsers: Array<{ browser: string | null; count: number; percentage: number }>;
    operating_systems: Array<{ os: string | null; count: number; percentage: number }>;
  }> {
    return this.request(`/projects/${projectId}/insights/devices?days=${days}`);
  }

  // Time-based access patterns
  async getTimePatterns(projectId: string, days = 7): Promise<{
    by_hour: Array<{ hour: number; count: number }>;
    by_day: Array<{ day: string; count: number }>;
  }> {
    return this.request(`/projects/${projectId}/insights/time?days=${days}`);
  }

  // Screen size distribution
  async getScreenSizes(projectId: string, days = 7): Promise<
    Array<{ resolution: string | null; count: number; percentage: number }>
  > {
    return this.request(`/projects/${projectId}/insights/screens?days=${days}`);
  }

  // Geo Distribution
  async getGeoDistribution(projectId: string, days = 7): Promise<
    Array<{
      country: string | null;
      country_code: string | null;
      city: string | null;
      count: number;
      percentage: number;
    }>
  > {
    return this.request(`/projects/${projectId}/insights/geo?days=${days}`);
  }

  // Top pages and referrers
  async getTopPages(projectId: string, days = 7): Promise<{
    top_pages: Array<{ url: string | null; views: number; avg_duration_ms: number | null }>;
    top_referrers: Array<{ referrer: string | null; count: number; percentage: number }>;
  }> {
    return this.request(`/projects/${projectId}/insights/pages?days=${days}`);
  }

  // Recent identified users
  async getRecentUsers(projectId: string, days = 7): Promise<
    Array<{
      user_identifier: string | null;
      session_count: number;
      total_events: number;
      last_seen: string;
      country: string | null;
    }>
  > {
    return this.request(`/projects/${projectId}/insights/users?days=${days}`);
  }

  // Search sessions by identifier
  async searchSessions(projectId: string, query: string, limit = 20): Promise<
    Array<{
      id: string;
      visitor_id: string;
      user_identifier: string | null;
      start_time: string;
      total_events: number;
      url: string | null;
      country: string | null;
      city: string | null;
    }>
  > {
    return this.request(`/projects/${projectId}/search?q=${encodeURIComponent(query)}&limit=${limit}`);
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // Intelligence (session understanding + bucket aggregates + LLM narratives)
  // ═══════════════════════════════════════════════════════════════════════════════

  async getIntelligenceOverview(projectId: string): Promise<IntelligenceOverview> {
    return this.request(`/projects/${projectId}/intelligence/overview`);
  }

  async listUnderstandings(
    projectId: string,
    opts: { intent?: string; outcome?: string; bucket?: string; sort?: string; limit?: number } = {},
  ): Promise<UnderstandingRow[]> {
    const params = new URLSearchParams();
    if (opts.intent) params.set("intent", opts.intent);
    if (opts.outcome) params.set("outcome", opts.outcome);
    if (opts.bucket) params.set("bucket", opts.bucket);
    if (opts.sort) params.set("sort", opts.sort);
    if (opts.limit) params.set("limit", String(opts.limit));
    const qs = params.toString();
    return this.request(
      `/projects/${projectId}/intelligence/understandings${qs ? `?${qs}` : ""}`,
    );
  }

  async listBuckets(
    projectId: string,
    opts: { intent?: string; outcome?: string; sort?: string; limit?: number } = {},
  ): Promise<BucketRow[]> {
    const params = new URLSearchParams();
    if (opts.intent) params.set("intent", opts.intent);
    if (opts.outcome) params.set("outcome", opts.outcome);
    if (opts.sort) params.set("sort", opts.sort);
    if (opts.limit) params.set("limit", String(opts.limit));
    const qs = params.toString();
    return this.request(
      `/projects/${projectId}/intelligence/buckets${qs ? `?${qs}` : ""}`,
    );
  }

  async getBucket(projectId: string, fingerprint: string): Promise<BucketDetail> {
    return this.request(
      `/projects/${projectId}/intelligence/buckets/${encodeURIComponent(fingerprint)}`,
    );
  }

  async regenerateBucket(
    projectId: string,
    fingerprint: string,
  ): Promise<{
    bucket_fingerprint: string;
    llm_enabled: boolean;
    status: string;
    llm_narrative: string | null;
    llm_hypothesis: string | null;
    llm_recommended_fix: string | null;
  }> {
    return this.request(
      `/projects/${projectId}/intelligence/buckets/${encodeURIComponent(fingerprint)}/regenerate`,
      { method: "POST" },
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // Super Galacha chat (AI assistant)
  // ═══════════════════════════════════════════════════════════════════════════════

  /**
   * Download the server-generated intelligence PDF for a project.
   * Resolves with a Blob the caller can save to disk via createObjectURL.
   */
  async downloadIntelligenceReport(projectId: string, days = 30): Promise<Blob> {
    const token = getToken();
    const res = await fetch(
      `${API_BASE}/projects/${projectId}/intelligence/report.pdf?days=${days}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || body.message || `Report download failed: ${res.status}`);
    }
    return res.blob();
  }

  async chatSuperGalacha(
    projectId: string,
    body: {
      messages: Array<{ role: "user" | "assistant"; content: string }>;
      context?: {
        page?: string;
        session_id?: string;
        bucket_fingerprint?: string;
      };
    },
  ): Promise<{
    reply: string;
    model: string;
    tokens_in: number | null;
    tokens_out: number | null;
    context_summary: string;
  }> {
    return this.request(`/projects/${projectId}/ai/chat`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async getSessionIntelligence(projectId: string, sessionId: string): Promise<SessionIntelligence> {
    return this.request(
      `/projects/${projectId}/intelligence/sessions/${sessionId}`,
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // Discovered flows (auto-detected site structure)
  // ═══════════════════════════════════════════════════════════════════════════════

  // ═══════════════════════════════════════════════════════════════════════════════
  // Page intelligence (per-page intent + outcome + friction)
  // ═══════════════════════════════════════════════════════════════════════════════

  async listPageIntelligence(
    projectId: string,
    opts: { sort?: "impact" | "friction" | "visits" | "success"; limit?: number } = {},
  ): Promise<Array<{
    template: string;
    page_type: string;
    inferred_intent: string;
    total_visits: number;
    unique_sessions: number;
    entry_count: number;
    exit_count: number;
    exit_success_count: number;
    exit_failure_count: number;
    avg_dwell_ms: number;
    avg_clicks: number;
    avg_inputs: number;
    form_submit_rate: number;
    error_rate: number;
    rage_rate: number;
    api_error_rate: number;
    success_rate: number;
    friction_score: number;
    impact_score: number;
    friction_signals: string[];
    common_input_fields: string[];
    common_api_endpoints: string[];
    common_click_targets: string[];
  }>> {
    const params = new URLSearchParams();
    if (opts.sort) params.set("sort", opts.sort);
    if (opts.limit) params.set("limit", String(opts.limit));
    const qs = params.toString();
    return this.request(
      `/projects/${projectId}/intelligence/pages${qs ? `?${qs}` : ""}`,
    );
  }

  async listDiscoveredFlows(projectId: string): Promise<Array<{
    id: string;
    name: string;
    entry_templates: string[];
    steps: string[];
    terminal_templates: string[];
    choke_templates: string[];
    volume_weekly: number;
    conversion_rate: number;
    avg_steps: number;
    dropoff_rates: Array<{ step: string; rate: number }>;
    status: string;
    discovered_at: string;
    approved_at: string | null;
  }>> {
    return this.request(`/projects/${projectId}/intelligence/flows`);
  }

  async updateFlowStatus(projectId: string, flowId: string, action: "approve" | "dismiss"): Promise<{ status: string; message?: string }> {
    return this.request(`/projects/${projectId}/intelligence/flows/${flowId}`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
  }

  async reclassifyAll(projectId: string): Promise<{ reset: number; message: string }> {
    return this.request(`/projects/${projectId}/intelligence/reclassify`, {
      method: "POST",
    });
  }

  async getIntentConfig(projectId: string): Promise<IntentConfigRow> {
    return this.request(`/projects/${projectId}/intelligence/config`);
  }

  async setIntentConfig(
    projectId: string,
    body: {
      rules: IntentRule[];
      success_url_patterns: string[];
      error_url_patterns: string[];
      default_weight: number;
    },
  ): Promise<IntentConfigRow> {
    return this.request(`/projects/${projectId}/intelligence/config`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }
}

export const api = new ApiClient();
