"""
Image generation router — ComfyUI endpoint + file upload.
"""

import shutil
from pathlib import Path

from fastapi import APIRouter, HTTPException, UploadFile, File

from config import get_settings
from models.schemas import ImageRequest, ImageResponse
from services.comfyui_service import generate_image

router = APIRouter(prefix="/api/image", tags=["image"])


@router.post("/generate", response_model=ImageResponse)
async def generate_image_endpoint(body: ImageRequest) -> ImageResponse:
    """Generate a background image via ComfyUI for the given prompt."""
    try:
        url = await generate_image(body.prompt)
        return ImageResponse(image_url=url)
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc))


@router.post("/upload", response_model=ImageResponse)
async def upload_image_endpoint(image: UploadFile = File(...)) -> ImageResponse:
    """
    Upload a user-provided background image.

    The file is saved to ``public/background.png`` (overwriting any
    existing AI-generated image).
    """
    if not image.content_type or not image.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Only image files are allowed")

    settings = get_settings()
    public_dir = settings.public_dir
    public_dir.mkdir(parents=True, exist_ok=True)

    dest = public_dir / "background.png"
    with dest.open("wb") as f:
        shutil.copyfileobj(image.file, f)

    return ImageResponse(image_url="/background.png")
