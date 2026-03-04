"""
Content generation router — Gemini-only endpoint for preview.
"""

from fastapi import APIRouter, HTTPException

from models.schemas import ContentRequest, ContentResponse
from services.gemini_service import generate_content

router = APIRouter(prefix="/api/content", tags=["content"])


@router.post("/generate", response_model=ContentResponse)
async def generate_content_endpoint(body: ContentRequest) -> ContentResponse:
    """
    Generate presentation slides and an image prompt for the given topic.

    This is a standalone preview endpoint — it does NOT start a render.
    Use ``POST /api/render`` to run the full pipeline.
    """
    try:
        return await generate_content(body.topic, slide_count=body.slide_count)
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
