"""
Render pipeline router — start jobs, poll status, download results.
"""

from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, HTTPException
from fastapi.responses import FileResponse

from config import get_settings
from models.schemas import RenderJobCreated, RenderStatus, TopicRequest
from services.render_service import run_render_pipeline
from utils.job_store import job_store

router = APIRouter(prefix="/api/render", tags=["render"])


@router.post("", response_model=RenderJobCreated, status_code=202)
async def start_render(body: TopicRequest, bg: BackgroundTasks) -> RenderJobCreated:
    """
    Queue a full render pipeline for the given topic.

    Returns immediately with a ``job_id``.  Poll ``GET /api/render/{job_id}``
    for progress.
    """
    job_id = await job_store.create_job(body.topic)
    bg.add_task(run_render_pipeline, job_id, body)
    return RenderJobCreated(job_id=job_id)


@router.get("/{job_id}", response_model=RenderStatus)
async def get_render_status(job_id: str) -> RenderStatus:
    """Return the current status of a render job."""
    status = await job_store.get_job(job_id)
    if status is None:
        raise HTTPException(status_code=404, detail=f"Job {job_id!r} not found")
    return status


@router.get("/{job_id}/download")
async def download_render(job_id: str) -> FileResponse:
    """Download the rendered MP4 video for a completed job."""
    status = await job_store.get_job(job_id)
    if status is None:
        raise HTTPException(status_code=404, detail=f"Job {job_id!r} not found")

    settings = get_settings()
    mp4_path = settings.output_dir / "video.mp4"

    if not mp4_path.exists():
        raise HTTPException(status_code=404, detail="Video file not yet available")

    # Sanitise topic to ASCII-safe filename (HTTP headers require latin-1)
    import re, unicodedata
    safe_name = unicodedata.normalize("NFKD", status.topic[:50])
    safe_name = safe_name.encode("ascii", "ignore").decode("ascii")
    safe_name = re.sub(r"[^a-zA-Z0-9_\- ]", "", safe_name).strip().replace(" ", "_") or "video"

    return FileResponse(
        path=str(mp4_path),
        media_type="video/mp4",
        filename=f"{safe_name}.mp4",
        headers={
            "Accept-Ranges": "bytes",
            "Content-Disposition": f'attachment; filename="{safe_name}.mp4"',
        },
    )


@router.get("", response_model=list[RenderStatus])
async def list_render_jobs() -> list[RenderStatus]:
    """List recent render jobs (newest first, max 20)."""
    return await job_store.list_jobs()
