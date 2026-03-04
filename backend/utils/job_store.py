"""
Persistent job store — survives backend restarts (--reload).

Jobs are kept in memory for speed AND persisted to a JSON file so they
survive uvicorn auto-reloads.  Thread-safe via asyncio.Lock.
"""

from __future__ import annotations

import asyncio
import json
import logging
import uuid
from datetime import datetime, timezone
from pathlib import Path

from models.schemas import JobStatus, RenderStatus

logger = logging.getLogger(__name__)

# Persistence file lives next to the backend package (outside backend/ to
# avoid triggering uvicorn --reload when it changes).
_STORE_PATH = Path(__file__).resolve().parent.parent.parent / ".jobs.json"


class _RenderJob:
    """Internal mutable job record."""

    __slots__ = (
        "job_id",
        "status",
        "progress",
        "current_step",
        "topic",
        "slides_count",
        "image_url",
        "slide_audio_files",
        "video_url",
        "error",
        "created_at",
        "updated_at",
    )

    def __init__(self, job_id: str, topic: str) -> None:
        now = datetime.now(timezone.utc)
        self.job_id = job_id
        self.status = JobStatus.QUEUED
        self.progress = 0
        self.current_step = "Queued"
        self.topic = topic
        self.slides_count = 0
        self.image_url: str | None = None
        self.slide_audio_files: list[str] = []
        self.video_url: str | None = None
        self.error: str | None = None
        self.created_at = now
        self.updated_at = now

    def to_dict(self) -> dict:
        """Serialise to a plain dict for JSON persistence."""
        return {
            "job_id": self.job_id,
            "status": self.status.value if isinstance(self.status, JobStatus) else self.status,
            "progress": self.progress,
            "current_step": self.current_step,
            "topic": self.topic,
            "slides_count": self.slides_count,
            "image_url": self.image_url,
            "slide_audio_files": self.slide_audio_files,
            "video_url": self.video_url,
            "error": self.error,
            "created_at": self.created_at.isoformat(),
            "updated_at": self.updated_at.isoformat(),
        }

    @classmethod
    def from_dict(cls, d: dict) -> "_RenderJob":
        """Restore from a plain dict."""
        job = object.__new__(cls)
        job.job_id = d["job_id"]
        job.status = JobStatus(d["status"])
        job.progress = d.get("progress", 0)
        job.current_step = d.get("current_step", "Unknown")
        job.topic = d.get("topic", "")
        job.slides_count = d.get("slides_count", 0)
        job.image_url = d.get("image_url")
        job.slide_audio_files = d.get("slide_audio_files", [])
        job.video_url = d.get("video_url")
        job.error = d.get("error")
        job.created_at = datetime.fromisoformat(d["created_at"])
        job.updated_at = datetime.fromisoformat(d["updated_at"])
        return job

    def to_schema(self) -> RenderStatus:
        return RenderStatus(
            job_id=self.job_id,
            status=self.status,
            progress=self.progress,
            current_step=self.current_step,
            topic=self.topic,
            slides_count=self.slides_count,
            image_url=self.image_url,
            slide_audio_files=self.slide_audio_files,
            video_url=self.video_url,
            error=self.error,
            created_at=self.created_at,
            updated_at=self.updated_at,
        )


class JobStore:
    """Async-safe job store with JSON file persistence."""

    def __init__(self, path: Path = _STORE_PATH) -> None:
        self._jobs: dict[str, _RenderJob] = {}
        self._lock = asyncio.Lock()
        self._path = path
        self._load()

    # ── Persistence helpers ───────────────────────────────────────────────

    def _load(self) -> None:
        """Load jobs from disk on startup."""
        if not self._path.exists():
            return
        try:
            data = json.loads(self._path.read_text())
            for d in data:
                job = _RenderJob.from_dict(d)
                self._jobs[job.job_id] = job
            logger.info("Loaded %d jobs from %s", len(self._jobs), self._path)
        except Exception as exc:
            logger.warning("Could not load job store from %s: %s", self._path, exc)

    def _save(self) -> None:
        """Write all jobs to disk (called inside the lock)."""
        try:
            data = [j.to_dict() for j in self._jobs.values()]
            self._path.write_text(json.dumps(data, indent=2) + "\n")
        except Exception as exc:
            logger.warning("Could not persist job store: %s", exc)

    # ── Public API ────────────────────────────────────────────────────────

    async def create_job(self, topic: str) -> str:
        job_id = uuid.uuid4().hex[:12]
        async with self._lock:
            self._jobs[job_id] = _RenderJob(job_id=job_id, topic=topic)
            self._save()
        return job_id

    async def get_job(self, job_id: str) -> RenderStatus | None:
        async with self._lock:
            job = self._jobs.get(job_id)
            return job.to_schema() if job else None

    async def update_job(
        self,
        job_id: str,
        *,
        status: JobStatus | None = None,
        progress: int | None = None,
        current_step: str | None = None,
        slides_count: int | None = None,
        image_url: str | None = None,
        slide_audio_files: list[str] | None = None,
        video_url: str | None = None,
        error: str | None = None,
    ) -> None:
        async with self._lock:
            job = self._jobs.get(job_id)
            if not job:
                return
            if status is not None:
                job.status = status
            if progress is not None:
                job.progress = progress
            if current_step is not None:
                job.current_step = current_step
            if slides_count is not None:
                job.slides_count = slides_count
            if image_url is not None:
                job.image_url = image_url
            if slide_audio_files is not None:
                job.slide_audio_files = slide_audio_files
            if video_url is not None:
                job.video_url = video_url
            if error is not None:
                job.error = error
            job.updated_at = datetime.now(timezone.utc)
            self._save()

    async def list_jobs(self, limit: int = 20) -> list[RenderStatus]:
        async with self._lock:
            jobs = sorted(
                self._jobs.values(),
                key=lambda j: j.created_at,
                reverse=True,
            )
            return [j.to_schema() for j in jobs[:limit]]


# Singleton instance
job_store = JobStore()
