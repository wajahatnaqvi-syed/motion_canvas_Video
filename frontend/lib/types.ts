/**
 * TypeScript interfaces matching the backend Pydantic schemas.
 */

export type JobStatus =
  | "queued"
  | "generating_content"
  | "generating_image"
  | "generating_audio"
  | "rendering"
  | "encoding"
  | "complete"
  | "failed";

/** POST /api/render request body */
export interface TopicRequest {
  topic: string;
  slides?: string[];
  circle_color?: string;
  skip_image?: boolean;
  skip_audio?: boolean;
}

/** POST /api/content/generate request body */
export interface ContentRequest {
  topic: string;
}

/** POST /api/image/generate request body */
export interface ImageRequest {
  prompt: string;
}

/** Response from /api/content/generate */
export interface ContentResponse {
  slides: string[];
  image_prompt: string;
  image_prompts: string[];
}

/** Response from /api/image/generate or /api/image/upload */
export interface ImageResponse {
  image_url: string;
}

/** Response from POST /api/render */
export interface RenderJobCreated {
  job_id: string;
  status: JobStatus;
  message: string;
}

/** Response from GET /api/render/{job_id} */
export interface RenderStatus {
  job_id: string;
  status: JobStatus;
  progress: number;
  current_step: string;
  topic: string;
  slides_count: number;
  image_url: string | null;
  slide_audio_files: string[];
  video_url: string | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

/** Health check response */
export interface HealthResponse {
  status: string;
  service: string;
}

/** Step label for the progress display */
export interface PipelineStep {
  key: JobStatus;
  label: string;
  icon: string;
}

export const PIPELINE_STEPS: PipelineStep[] = [
  { key: "queued", label: "Queued", icon: "⏳" },
  { key: "generating_content", label: "Generating Content", icon: "📝" },
  { key: "generating_image", label: "Generating Images", icon: "🎨" },
  { key: "generating_audio", label: "Generating Voice", icon: "🎙️" },
  { key: "rendering", label: "Rendering Frames", icon: "🎬" },
  { key: "encoding", label: "Encoding Video", icon: "📦" },
  { key: "complete", label: "Complete", icon: "✅" },
];
