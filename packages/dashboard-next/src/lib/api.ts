import { getToken, clearAuth } from "./auth";
import type {
  AuthResponse,
  Project,
  ProjectMember,
  ProjectPlatform,
  SessionsResponse,
  SessionDetail,
  CreditsResponse,
  AdminStats,
  ProjectAnalytics,
} from "./types";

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

  async createProject(name: string, platform: ProjectPlatform = 'web'): Promise<{ project: Project }> {
    return this.request<{ project: Project }>("/projects", {
      method: "POST",
      body: JSON.stringify({ name, platform }),
    });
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

  // Errors
  async getTopErrors(projectId?: string, days = 7): Promise<{
    errors: Array<{ message: string; count: number; last_seen: string; source: string | null }>;
    total_errors: number;
  }> {
    const params = new URLSearchParams({ days: days.toString() });
    if (projectId) params.set("project_id", projectId);
    return this.request(`/errors?${params}`);
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // Advanced Insights
  // ═══════════════════════════════════════════════════════════════════════════════

  // Core Web Vitals
  async getWebVitals(projectId: string, days = 7): Promise<{
    avg_lcp: number | null;
    avg_fid: number | null;
    avg_cls: number | null;
    avg_fcp: number | null;
    avg_ttfb: number | null;
    p75_lcp: number | null;
    p75_fid: number | null;
    p75_cls: number | null;
    good_lcp_pct: number | null;
    good_fid_pct: number | null;
    good_cls_pct: number | null;
  }> {
    return this.request(`/projects/${projectId}/vitals?days=${days}`);
  }

  // Scroll Depth
  async getScrollDepth(projectId: string, days = 7): Promise<{
    depths: Array<{ depth: string; percentage: number }>;
    by_page: Array<{
      url: string;
      depth_25_pct: number;
      depth_50_pct: number;
      depth_75_pct: number;
      depth_100_pct: number;
      sessions: number;
    }>;
  }> {
    return this.request(`/projects/${projectId}/scroll-depth?days=${days}`);
  }

  // Click Heatmap
  async getHeatmap(projectId: string, days = 7, url?: string): Promise<
    Array<{ x: number; y: number; count: number }>
  > {
    const params = new URLSearchParams({ days: days.toString() });
    if (url) params.set("url", url);
    return this.request(`/projects/${projectId}/heatmap?${params}`);
  }

  // Rage Clicks (frustration)
  async getRageClicks(projectId: string, days = 7): Promise<
    Array<{ target: string | null; count: number; avg_clicks: number }>
  > {
    return this.request(`/projects/${projectId}/rage-clicks?days=${days}`);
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
    return this.request(`/projects/${projectId}/geo?days=${days}`);
  }

  // User Journey
  async getJourney(projectId: string, days = 7): Promise<{
    top_pages: Array<{
      url: string;
      views: number;
      avg_time_on_page_ms: number | null;
      bounce_rate: number;
    }>;
    top_entry_pages: Array<{
      url: string;
      views: number;
      avg_time_on_page_ms: number | null;
      bounce_rate: number;
    }>;
    top_exit_pages: Array<{
      url: string;
      views: number;
      avg_time_on_page_ms: number | null;
      bounce_rate: number;
    }>;
  }> {
    return this.request(`/projects/${projectId}/journey?days=${days}`);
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
    }>
  > {
    return this.request(`/projects/${projectId}/search?q=${encodeURIComponent(query)}&limit=${limit}`);
  }
}

export const api = new ApiClient();
