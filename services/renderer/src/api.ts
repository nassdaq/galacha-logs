/** Thin HTTP client for the Galacha renderer-queue API. */

import axios, { AxiosInstance } from "axios";
import { config } from "./config.js";

export interface RenderJob {
  id: string;
  project_id: string;
  storage_backend: string;
  start_time: string;
  end_time: string | null;
  metadata: Record<string, unknown>;
}

export class GalachaApi {
  private http: AxiosInstance;
  constructor() {
    this.http = axios.create({
      baseURL: config.apiBaseUrl,
      timeout: 30_000,
      headers: { Authorization: `Bearer ${config.rendererToken}` },
    });
  }

  /** Atomic claim. Null if no job ready. */
  async nextJob(): Promise<RenderJob | null> {
    const { data } = await this.http.get<RenderJob | null>("/api/v1/renderer/jobs/next");
    return data ?? null;
  }

  async complete(id: string, videoPath: string, metaPath: string): Promise<void> {
    await this.http.patch(`/api/v1/renderer/jobs/${id}`, {
      status: "done",
      video_path: videoPath,
      meta_path: metaPath,
    });
  }

  async fail(id: string, error: string): Promise<void> {
    await this.http.patch(`/api/v1/renderer/jobs/${id}`, {
      status: "failed",
      error: error.slice(0, 500),
    });
  }
}
