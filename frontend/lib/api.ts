/**
 * Typed API client for the FastAPI backend.
 *
 * All functions call endpoints via the Next.js rewrite proxy (/api/...) so
 * they work in both development (proxy → localhost:8000) and production.
 */

import type {
  ContentResponse,
  ImageResponse,
  RenderJobCreated,
  RenderStatus,
} from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

async function apiFetch<T>(
  path: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...init?.headers,
    },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`API error ${res.status}: ${body}`);
  }

  return res.json() as Promise<T>;
}

// ── Content ──────────────────────────────────────────────────────────────────

/** Generate slides + image prompt from a topic (Gemini only — no render). */
export async function generateContent(
  topic: string,
  slideCount?: number
): Promise<ContentResponse> {
  return apiFetch<ContentResponse>("/api/content/generate", {
    method: "POST",
    body: JSON.stringify({ topic, slide_count: slideCount }),
  });
}

// ── Image ────────────────────────────────────────────────────────────────────

/** Generate a background image via ComfyUI. */
export async function generateImage(prompt: string): Promise<ImageResponse> {
  return apiFetch<ImageResponse>("/api/image/generate", {
    method: "POST",
    body: JSON.stringify({ prompt }),
  });
}

/** Upload a user-provided background image. */
export async function uploadImage(file: File): Promise<ImageResponse> {
  const form = new FormData();
  form.append("image", file);

  const res = await fetch(`${API_BASE}/api/image/upload`, {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    throw new Error(`Upload failed: ${res.status}`);
  }

  return res.json() as Promise<ImageResponse>;
}

// ── Render ───────────────────────────────────────────────────────────────────

/** Start a full render pipeline. Returns a job_id for polling. */
export async function startRender(request: {
  topic: string;
  slides?: string[];
  circle_color?: string;
  bg_color?: string;
  skip_image?: boolean;
  skip_audio?: boolean;
  duration?: number;
}): Promise<RenderJobCreated> {
  return apiFetch<RenderJobCreated>("/api/render", {
    method: "POST",
    body: JSON.stringify(request),
  });
}

/** Poll the status of a render job. */
export async function getRenderStatus(
  jobId: string
): Promise<RenderStatus> {
  return apiFetch<RenderStatus>(`/api/render/${jobId}`);
}

/** Get the download URL for a completed render. */
export function getDownloadUrl(jobId: string): string {
  return `${API_BASE}/api/render/${jobId}/download`;
}

/** List recent render jobs. */
export async function listRenderJobs(): Promise<RenderStatus[]> {
  return apiFetch<RenderStatus[]>("/api/render");
}

// ── Health ───────────────────────────────────────────────────────────────────

export async function checkHealth(): Promise<{ status: string }> {
  return apiFetch<{ status: string }>("/health");
}
