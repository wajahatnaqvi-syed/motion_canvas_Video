"""
ComfyUI image generation service — queues a Flux 2 workflow and polls for the result.

Ported from server.js buildComfyUIWorkflow() + generateBackgroundImage() (lines 244-380).
"""

from __future__ import annotations

import asyncio
import logging
import random
import sys
import time

import re

import httpx

from config import get_settings

logger = logging.getLogger(__name__)

# ── Workflow builder (mirrors server.js buildComfyUIWorkflow) ─────────────────

def _build_workflow(image_prompt: str) -> dict:
    """Return the ComfyUI workflow dict for Flux 2 image generation."""
    return {
        "6": {
            "inputs": {"text": image_prompt, "clip": ["38", 0]},
            "class_type": "CLIPTextEncode",
            "_meta": {"title": "CLIP Text Encode (Positive Prompt)"},
        },
        "8": {
            "inputs": {"samples": ["13", 0], "vae": ["10", 0]},
            "class_type": "VAEDecode",
            "_meta": {"title": "VAE Decode"},
        },
        "10": {
            "inputs": {"vae_name": "flux2-vae.safetensors"},
            "class_type": "VAELoader",
            "_meta": {"title": "Load VAE"},
        },
        "12": {
            "inputs": {
                "unet_name": "flux2_dev_fp8mixed.safetensors",
                "weight_dtype": "default",
            },
            "class_type": "UNETLoader",
            "_meta": {"title": "Load Diffusion Model"},
        },
        "13": {
            "inputs": {
                "noise": ["25", 0],
                "guider": ["22", 0],
                "sampler": ["16", 0],
                "sigmas": ["48", 0],
                "latent_image": ["47", 0],
            },
            "class_type": "SamplerCustomAdvanced",
            "_meta": {"title": "SamplerCustomAdvanced"},
        },
        "16": {
            "inputs": {"sampler_name": "euler"},
            "class_type": "KSamplerSelect",
            "_meta": {"title": "KSamplerSelect"},
        },
        "22": {
            "inputs": {"model": ["12", 0], "conditioning": ["26", 0]},
            "class_type": "BasicGuider",
            "_meta": {"title": "BasicGuider"},
        },
        "25": {
            "inputs": {"noise_seed": random.randint(0, sys.maxsize)},
            "class_type": "RandomNoise",
            "_meta": {"title": "RandomNoise"},
        },
        "26": {
            "inputs": {"guidance": 7, "conditioning": ["6", 0]},
            "class_type": "FluxGuidance",
            "_meta": {"title": "FluxGuidance"},
        },
        "38": {
            "inputs": {
                "clip_name": "mistral_3_small_flux2_fp8.safetensors",
                "type": "flux2",
                "device": "default",
            },
            "class_type": "CLIPLoader",
            "_meta": {"title": "Load CLIP"},
        },
        "47": {
            "inputs": {"width": 1248, "height": 832, "batch_size": 1},
            "class_type": "EmptyFlux2LatentImage",
            "_meta": {"title": "Empty Flux 2 Latent"},
        },
        "48": {
            "inputs": {"steps": 30, "width": 1248, "height": 832},
            "class_type": "Flux2Scheduler",
            "_meta": {"title": "Flux2Scheduler"},
        },
        "67": {
            "inputs": {"filename_prefix": "background", "images": ["8", 0]},
            "class_type": "SaveImage",
            "_meta": {"title": "Save Image"},
        },
    }


# ── Public API ────────────────────────────────────────────────────────────────

async def generate_image(image_prompt: str, filename: str = "background") -> str:
    """
    Queue an image generation job on ComfyUI, poll for completion,
    download the result, and save it to ``public/{filename}.png``.

    Returns the relative URL ``/{filename}.png``.
    """
    settings = get_settings()
    comfy_url = settings.comfyui_url

    # Sanitize: strip quoted strings — Flux renders them as visible text
    image_prompt = re.sub(r'["\u201c\u201d][^"\u201c\u201d]*["\u201c\u201d]', '', image_prompt)
    image_prompt = re.sub(r"['‘’][^'‘’]*['‘’]", '', image_prompt)
    # Remove stray quote marks
    image_prompt = image_prompt.replace('"', '').replace("'", '')
    # Collapse extra whitespace / commas
    image_prompt = re.sub(r'[\s,]+', ' ', image_prompt).strip()

    # Always enforce no-text instruction in the prompt — prepend AND append
    anti_text_prefix = (
        "TEXT-FREE IMAGE with absolutely no text, no words, no letters, "
        "no numbers, no writing, no typography, no signs, no labels anywhere. "
    )
    anti_text_suffix = (
        ", absolutely no text, no words, no letters, no numbers, "
        "no writing, no typography, no signs, no labels, no watermarks, "
        "no logos, no captions, no titles, pure visual scene only"
    )
    image_prompt = anti_text_prefix + image_prompt
    if "pure visual scene" not in image_prompt.lower():
        image_prompt += anti_text_suffix

    logger.info("[comfyui] Generating image '%s' …", filename)
    logger.info("[comfyui] Prompt (first 150): %s", image_prompt[:150])

    workflow = _build_workflow(image_prompt)

    async with httpx.AsyncClient(timeout=30.0) as client:
        # ── Queue the prompt ──────────────────────────────────────────────
        queue_resp = await client.post(
            f"{comfy_url}/prompt",
            json={"prompt": workflow},
        )
        if queue_resp.status_code != 200:
            raise RuntimeError(
                f"ComfyUI queue failed ({queue_resp.status_code}): {queue_resp.text[:500]}"
            )

        prompt_id: str = queue_resp.json()["prompt_id"]
        logger.info("[comfyui] Queued prompt: %s (filename=%s)", prompt_id, filename)

    # ── Poll for completion (up to 5 min) ─────────────────────────────────
    timeout = 300  # seconds
    start = time.monotonic()

    async with httpx.AsyncClient(timeout=30.0) as client:
        while time.monotonic() - start < timeout:
            await asyncio.sleep(3)

            hist_resp = await client.get(f"{comfy_url}/history/{prompt_id}")
            history = hist_resp.json()

            if prompt_id not in history:
                continue

            outputs = history[prompt_id].get("outputs", {})
            save_node = outputs.get("67", {})
            images = save_node.get("images", [])

            if not images:
                raise RuntimeError("No images in ComfyUI output")

            img_meta = images[0]
            img_url = (
                f"{comfy_url}/view"
                f"?filename={img_meta['filename']}"
                f"&subfolder={img_meta.get('subfolder', '')}"
                f"&type={img_meta.get('type', 'output')}"
            )

            img_resp = await client.get(img_url)
            if img_resp.status_code != 200:
                raise RuntimeError("Failed to download image from ComfyUI")

            # Save to public/{filename}.png
            public_dir = settings.public_dir
            public_dir.mkdir(parents=True, exist_ok=True)
            image_path = public_dir / f"{filename}.png"
            image_path.write_bytes(img_resp.content)

            logger.info(
                "[comfyui] Image saved: %s (%d bytes)",
                image_path,
                len(img_resp.content),
            )
            return f"/{filename}.png"

    raise RuntimeError("ComfyUI generation timed out after 5 minutes")


async def generate_image_batch(
    prompts: list[str],
    filenames: list[str] | None = None,
) -> list[str]:
    """
    Generate multiple images via ComfyUI.  Queues them all at once, then
    polls each one for completion.  Returns a list of relative image URLs.

    If a single image fails, a fallback empty string is used for that slot.
    """
    settings = get_settings()
    comfy_url = settings.comfyui_url
    public_dir = settings.public_dir
    public_dir.mkdir(parents=True, exist_ok=True)

    if filenames is None:
        filenames = [f"slide_bg_{i}" for i in range(len(prompts))]

    logger.info("[comfyui] Batch generating %d images …", len(prompts))

    # ── Queue all prompts ─────────────────────────────────────────────────
    prompt_ids: list[tuple[str, str, str]] = []  # (prompt_id, filename, prompt)

    async with httpx.AsyncClient(timeout=30.0) as client:
        for i, (prompt_text, fname) in enumerate(zip(prompts, filenames)):
            try:
                workflow = _build_workflow(prompt_text)
                queue_resp = await client.post(
                    f"{comfy_url}/prompt",
                    json={"prompt": workflow},
                )
                if queue_resp.status_code != 200:
                    logger.warning("[comfyui] Failed to queue image %d: %s", i, queue_resp.text[:200])
                    prompt_ids.append(("", fname, prompt_text))
                    continue
                pid = queue_resp.json()["prompt_id"]
                prompt_ids.append((pid, fname, prompt_text))
                logger.info("[comfyui] Queued batch image %d/%d: %s", i + 1, len(prompts), pid)
            except Exception as exc:
                logger.warning("[comfyui] Queue error for image %d: %s", i, exc)
                prompt_ids.append(("", fname, prompt_text))

    # ── Poll all prompts for completion ───────────────────────────────────
    results: list[str] = [""] * len(prompts)
    pending = {i for i, (pid, _, _) in enumerate(prompt_ids) if pid}
    timeout = 600  # 10 min total for batch
    start = time.monotonic()

    async with httpx.AsyncClient(timeout=30.0) as client:
        while pending and time.monotonic() - start < timeout:
            await asyncio.sleep(3)

            for i in list(pending):
                pid, fname, _ = prompt_ids[i]
                try:
                    hist_resp = await client.get(f"{comfy_url}/history/{pid}")
                    history = hist_resp.json()

                    if pid not in history:
                        continue

                    outputs = history[pid].get("outputs", {})
                    save_node = outputs.get("67", {})
                    images = save_node.get("images", [])

                    if not images:
                        logger.warning("[comfyui] No images for batch slot %d", i)
                        pending.discard(i)
                        continue

                    img_meta = images[0]
                    img_url = (
                        f"{comfy_url}/view"
                        f"?filename={img_meta['filename']}"
                        f"&subfolder={img_meta.get('subfolder', '')}"
                        f"&type={img_meta.get('type', 'output')}"
                    )
                    img_resp = await client.get(img_url)
                    if img_resp.status_code != 200:
                        logger.warning("[comfyui] Download failed for batch slot %d", i)
                        pending.discard(i)
                        continue

                    image_path = public_dir / f"{fname}.png"
                    image_path.write_bytes(img_resp.content)
                    results[i] = f"/{fname}.png"
                    logger.info(
                        "[comfyui] Batch image %d/%d saved: %s (%d bytes)",
                        i + 1, len(prompts), image_path, len(img_resp.content),
                    )
                    pending.discard(i)

                except Exception as exc:
                    logger.warning("[comfyui] Poll error for batch slot %d: %s", i, exc)

    if pending:
        logger.warning("[comfyui] %d images timed out in batch", len(pending))

    successful = sum(1 for r in results if r)
    logger.info("[comfyui] Batch complete: %d/%d images generated", successful, len(prompts))
    return results
