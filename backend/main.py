"""
AI Video Generation Pipeline — FastAPI application entry point.

Run:
    uvicorn main:app --reload --port 8000
"""

from __future__ import annotations

import logging
import sys
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from config import get_settings
from models.schemas import HealthResponse
from routers import content, image, render

# ── Logging ───────────────────────────────────────────────────────────────────

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(name)s  %(message)s",
    stream=sys.stdout,
)
logger = logging.getLogger(__name__)


# ── Lifespan ──────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    logger.info("AI Video Pipeline starting …")
    logger.info("  Gemini model : %s", settings.gemini_model)
    logger.info("  ComfyUI URL  : %s", settings.comfyui_url)
    logger.info("  Worker dir   : %s", settings.render_worker_dir)
    logger.info("  CORS origins : %s", settings.cors_origin_list)
    yield
    logger.info("AI Video Pipeline shutting down.")


# ── App ───────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="AI Video Generation Pipeline",
    description=(
        "Submit a topic → Gemini generates slides + image prompt → "
        "ComfyUI generates a background → Motion Canvas renders the video."
    ),
    version="1.0.0",
    lifespan=lifespan,
)

# ── CORS ──────────────────────────────────────────────────────────────────────

settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Static files (public/ directory — serves background images) ───────────────

public_dir = settings.public_dir
if public_dir.exists():
    app.mount("/static", StaticFiles(directory=str(public_dir)), name="static")

# ── Routers ───────────────────────────────────────────────────────────────────

app.include_router(content.router)
app.include_router(image.router)
app.include_router(render.router)


# ── Health check ──────────────────────────────────────────────────────────────

@app.get("/health", response_model=HealthResponse, tags=["health"])
async def health() -> HealthResponse:
    return HealthResponse()


# ── CLI entry point ───────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "main:app",
        host=settings.host,
        port=settings.port,
        reload=True,
    )
