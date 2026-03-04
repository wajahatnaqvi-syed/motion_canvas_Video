"""
Application configuration — loads values from .env via pydantic-settings.
"""

from __future__ import annotations

import os
from pathlib import Path
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=os.path.join(os.path.dirname(__file__), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # ── Gemini ────────────────────────────────────────────────────────────
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.0-flash"

    # ── ComfyUI ───────────────────────────────────────────────────────────
    comfyui_url: str = "http://110.93.240.151:8191"

    # ── TTS (ChatterboxTTS via ComfyUI) ───────────────────────────────────
    comfyui_tts_url: str = "http://110.93.240.151:8191"
    tts_reference_audio: str = "Admission Counsellor USA English.mp3"

    # ── Render worker (existing Motion Canvas project) ────────────────────
    render_worker_dir: str = "/home/syed/animations/my-animation"

    # ── Server ────────────────────────────────────────────────────────────
    host: str = "0.0.0.0"
    port: int = 8000
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # ── Derived paths ─────────────────────────────────────────────────────
    @property
    def variables_path(self) -> Path:
        return Path(self.render_worker_dir) / "src" / "variables.json"

    @property
    def output_dir(self) -> Path:
        return Path(self.render_worker_dir) / "output"

    @property
    def public_dir(self) -> Path:
        return Path(self.render_worker_dir) / "public"

    @property
    def gemini_url(self) -> str:
        return (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.gemini_model}:generateContent?key={self.gemini_api_key}"
        )

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
