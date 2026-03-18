import { getToken, clearAuth } from "./auth";
import type {
  AuthResponse,
  Project,
  SessionsResponse,
  SessionDetail,
  CreditsResponse,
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

  async createProject(name: string): Promise<{ project: Project }> {
    return this.request<{ project: Project }>("/projects", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
  }

  // Sessions
  async getSessions(
    projectId: string,
    page = 1,
    limit = 20,
  ): Promise<SessionsResponse> {
    return this.request<SessionsResponse>(
      `/sessions?project_id=${projectId}&page=${page}&limit=${limit}`,
    );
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

  /** Batch: fetch ALL segment events in one request (much faster than N individual) */
  async getAllSegmentData(sessionId: string): Promise<unknown[]> {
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

    return res.json();
  }

  // Credits
  async getCredits(): Promise<CreditsResponse> {
    return this.request<CreditsResponse>("/credits");
  }
}

export const api = new ApiClient();
