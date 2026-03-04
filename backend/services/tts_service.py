"""
TTS (Text-to-Speech) service — generates voice narration for slides
using ChatterboxTTS via ComfyUI (port 8188).

Each slide's text is sent to ComfyUI → ChatterboxTTS generates speech
using a reference voice → audio is downloaded and saved locally.
"""

from __future__ import annotations

import asyncio
import logging
import random
import subprocess
import sys
import time
from pathlib import Path

import httpx

from config import get_settings

logger = logging.getLogger(__name__)


# ── Workflow builder ──────────────────────────────────────────────────────────

def _build_tts_workflow(text: str, reference_audio: str) -> dict:
    """Return the ComfyUI workflow dict for ChatterboxTTS."""
    return {
        "1": {
            "inputs": {
                "text": text,
                "model_pack_name": "resembleai_default_voice",
                "max_new_tokens": 1000,
                "flow_cfg_scale": 0.7,
                "repetition_penalty": 1.2,
                "min_p": 0.05,
                "top_p": 1.0,
                "use_watermark": False,
                "exaggeration": 0.5,
                "cfg_weight": 0.5,
                "temperature": 0.8,
                "seed": random.randint(0, 2**31),
                "audio_prompt": ["5", 0],
            },
            "class_type": "ChatterboxTTS",
            "_meta": {"title": "Chatterbox TTS (Multilingual)"},
        },
        "5": {
            "inputs": {
                "audio": reference_audio,
                "audioUI": "",
            },
            "class_type": "LoadAudio",
            "_meta": {"title": "Load Audio"},
        },
        "6": {
            "inputs": {
                "filename_prefix": "audio/ComfyUI",
                "audioUI": "",
                "audio": ["1", 0],
            },
            "class_type": "SaveAudio",
            "_meta": {"title": "Save Audio (FLAC)"},
        },
    }


# ── Single slide TTS ─────────────────────────────────────────────────────────

async def _generate_slide_audio(
    text: str,
    comfy_url: str,
    reference_audio: str,
    timeout_secs: int = 300,
) -> bytes:
    """
    Queue a TTS job on ComfyUI, poll for completion, download the audio.

    Returns the raw audio bytes (FLAC).
    """
    workflow = _build_tts_workflow(text, reference_audio)

    async with httpx.AsyncClient(timeout=30.0) as client:
        # Queue the prompt
        queue_resp = await client.post(
            f"{comfy_url}/prompt",
            json={"prompt": workflow},
        )
        if queue_resp.status_code != 200:
            raise RuntimeError(
                f"ComfyUI TTS queue failed ({queue_resp.status_code}): "
                f"{queue_resp.text[:500]}"
            )

        prompt_id: str = queue_resp.json()["prompt_id"]
        logger.info("[tts] Queued TTS prompt: %s", prompt_id)

    # Poll for completion
    start = time.monotonic()
    async with httpx.AsyncClient(timeout=30.0) as client:
        while time.monotonic() - start < timeout_secs:
            await asyncio.sleep(3)

            hist_resp = await client.get(f"{comfy_url}/history/{prompt_id}")
            history = hist_resp.json()

            if prompt_id not in history:
                continue

            outputs = history[prompt_id].get("outputs", {})
            save_node = outputs.get("6", {})
            audios = save_node.get("audio", [])

            if not audios:
                # Check if the job errored
                status_info = history[prompt_id].get("status", {})
                if status_info.get("status_str") == "error":
                    msgs = status_info.get("messages", [])
                    raise RuntimeError(f"ComfyUI TTS failed: {msgs}")
                continue

            audio_meta = audios[0]
            audio_url = (
                f"{comfy_url}/view"
                f"?filename={audio_meta['filename']}"
                f"&subfolder={audio_meta.get('subfolder', '')}"
                f"&type={audio_meta.get('type', 'output')}"
            )

            audio_resp = await client.get(audio_url)
            if audio_resp.status_code != 200:
                raise RuntimeError("Failed to download audio from ComfyUI")

            logger.info(
                "[tts] Audio downloaded: %s (%d bytes)",
                audio_meta["filename"],
                len(audio_resp.content),
            )
            return audio_resp.content

    raise RuntimeError("ComfyUI TTS generation timed out")


# ── Public API ────────────────────────────────────────────────────────────────

async def generate_narration(slides: list[str]) -> tuple[list[str], list[float], str | None]:
    """
    Generate narration audio for each slide.
    Returns:
      (audio_file_urls, audio_durations, master_audio_absolute_path)
    """
    settings = get_settings()
    comfy_url = settings.comfyui_tts_url
    reference_audio = settings.tts_reference_audio
    output_dir = settings.output_dir / "audio"
    output_dir.mkdir(exist_ok=True)

    if not comfy_url:
        logger.warning("[tts] No TTS ComfyUI URL configured — skipping narration")
        return [], [], None

    # Check if ComfyUI TTS service is reachable
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(f"{comfy_url}/system_stats")
            if resp.status_code != 200:
                raise ConnectionError()
    except Exception:
        logger.warning(
            "[tts] ComfyUI TTS at %s not reachable — skipping narration", comfy_url
        )
        return [], [], None

    tasks = [
        _generate_slide_audio(slide, comfy_url, reference_audio) for slide in slides
    ]
    results = await asyncio.gather(*tasks, return_exceptions=True)

    audio_files = []
    audio_durations = []
    absolute_paths = []

    for i, res in enumerate(results):
        if isinstance(res, bytes):
            filename = f"slide_{i}.flac"
            filepath = output_dir / filename
            filepath.write_bytes(res)
            
            # Measure duration
            try:
                cmd = [
                    "ffprobe", "-v", "error", "-show_entries", "format=duration", 
                    "-of", "default=noprint_wrappers=1:nokey=1", str(filepath)
                ]
                out = subprocess.check_output(cmd).decode().strip()
                duration = float(out)
            except Exception as e:
                logger.error("[tts] Failed to measure duration for %s: %s", filepath, e)
                duration = 10.0 # fallback

            audio_files.append(f"/output/audio/{filename}")
            audio_durations.append(duration)
            absolute_paths.append(str(filepath))
            logger.info("[tts] Saved slide %d audio to %s (%.2fs)", i, filename, duration)
        else:
            logger.error("[tts] Failed to generate audio for slide %d: %s", i, res)
            audio_files.append("")  # Placeholder for failed audio
            audio_durations.append(10.0) # Fallback duration

    master_audio_path = None
    if absolute_paths:
        try:
            # Create a file list for ffmpeg concat
            concat_file_path = output_dir / "concat_list.txt"
            with open(concat_file_path, "w") as f:
                for path in absolute_paths:
                    f.write(f"file '{path}'\n")

            master_audio_path = output_dir / "master_audio.wav"
            if master_audio_path.exists():
                master_audio_path.unlink()

            cmd = [
                "ffmpeg", "-y", "-f", "concat", "-safe", "0", 
                "-i", str(concat_file_path), "-c", "pcm_s16le", str(master_audio_path)
            ]
            subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            logger.info("[tts] Master audio created: %s", master_audio_path)
            master_audio_path = str(master_audio_path)
        except Exception as e:
            logger.error("[tts] Failed to stitch master audio: %s", e)
            master_audio_path = None

    return audio_files, audio_durations, master_audio_path
