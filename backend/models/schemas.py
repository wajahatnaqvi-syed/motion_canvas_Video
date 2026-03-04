"""
Pydantic models (request / response schemas) for the AI Video Pipeline API.
"""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field


# ── Enums ─────────────────────────────────────────────────────────────────────

class JobStatus(str, Enum):
    QUEUED = "queued"
    GENERATING_CONTENT = "generating_content"
    GENERATING_IMAGE = "generating_image"
    GENERATING_AUDIO = "generating_audio"
    RENDERING = "rendering"
    ENCODING = "encoding"
    COMPLETE = "complete"
    FAILED = "failed"


# ── Request schemas ───────────────────────────────────────────────────────────

class TopicRequest(BaseModel):
    """Request body for /api/render — kicks off full pipeline."""

    topic: str = Field(..., min_length=1, max_length=500, description="The presentation topic")
    slides: Optional[list[str]] = Field(
        default=None,
        description="Optional pre-written slides. If omitted, Gemini generates them.",
    )
    circle_color: str = Field(
        default="#D4AF37",
        description="Accent colour for the animation",
    )
    bg_color: str = Field(
        default="#08090d",
        description="Background colour for the video",
    )
    skip_image: bool = Field(
        default=False,
        description="If true, skip ComfyUI image generation",
    )
    duration: int = Field(
        default=60,
        description="Target video duration in seconds (10, 20, 60, 120)",
    )
    skip_audio: bool = Field(
        default=False,
        description="If true, skip TTS voice narration",
    )


class ContentRequest(BaseModel):
    """Request body for /api/content/generate — Gemini only."""

    topic: str = Field(..., min_length=1, max_length=500)
    slide_count: int = Field(
        default=6,
        ge=1,
        le=20,
        description="Number of slides to generate (based on duration preset)",
    )


class ImageRequest(BaseModel):
    """Request body for /api/image/generate — ComfyUI only."""

    prompt: str = Field(..., min_length=1, max_length=2000)


# ── Response schemas ──────────────────────────────────────────────────────────

class ContentResponse(BaseModel):
    """Response from Gemini content generation."""

    slides: list[str]
    image_prompt: str
    image_prompts: list[str] = Field(
        default_factory=list,
        description="Per-slide image prompts (one per slide)",
    )


class ImageResponse(BaseModel):
    """Response from ComfyUI image generation."""

    image_url: str


class RenderJobCreated(BaseModel):
    """Returned when a render job is successfully queued."""

    job_id: str
    status: JobStatus = JobStatus.QUEUED
    message: str = "Render job queued"


class RenderStatus(BaseModel):
    """Current status of a render job — returned by GET /api/render/{job_id}."""

    job_id: str
    status: JobStatus
    progress: int = Field(default=0, ge=0, le=100)
    current_step: str = ""
    topic: str = ""
    slides_count: int = 0
    image_url: Optional[str] = None
    slide_audio_files: list[str] = Field(default_factory=list)
    video_url: Optional[str] = None
    error: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class HealthResponse(BaseModel):
    status: str = "ok"
    service: str = "ai-video-pipeline"
