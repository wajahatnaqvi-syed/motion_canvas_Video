"""
Test script to verify ComfyUI image generation on port 8191.
Uses the exact same workflow and logic as the actual project.
"""

import asyncio
import json
import random
import sys
import time

import httpx

COMFYUI_URL = "http://110.93.240.151:8191"
OUTPUT_FILE = "test_generated_image.png"


def build_workflow(image_prompt: str) -> dict:
    """Same workflow as comfyui_service.py — Flux 2 image generation."""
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
            "inputs": {"filename_prefix": "test_bg", "images": ["8", 0]},
            "class_type": "SaveImage",
            "_meta": {"title": "Save Image"},
        },
    }


async def test_image_generation():
    prompt = (
        "TEXT-FREE IMAGE with absolutely no text, no words, no letters. "
        "Cinematic professional background scene related to Python programming. "
        "Abstract blurred environment with code-like patterns, soft blue and green lighting, "
        "bokeh, photorealistic, 8k quality, pure visual scene only"
    )

    print(f"[TEST] ComfyUI URL: {COMFYUI_URL}")
    print(f"[TEST] Prompt: {prompt[:100]}...")

    # Step 1: Check ComfyUI is reachable
    print("\n[Step 1] Checking ComfyUI is reachable...")
    async with httpx.AsyncClient(timeout=10.0) as client:
        try:
            resp = await client.get(f"{COMFYUI_URL}/queue")
            queue_data = resp.json()
            running = len(queue_data.get("queue_running", []))
            pending = len(queue_data.get("queue_pending", []))
            print(f"  Queue status: {running} running, {pending} pending")
        except Exception as e:
            print(f"  ERROR: Cannot reach ComfyUI at {COMFYUI_URL}: {e}")
            return False

    # Step 2: Queue the prompt
    print("\n[Step 2] Queuing image generation prompt...")
    workflow = build_workflow(prompt)

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            queue_resp = await client.post(
                f"{COMFYUI_URL}/prompt",
                json={"prompt": workflow},
            )
            if queue_resp.status_code != 200:
                print(f"  ERROR: Queue failed ({queue_resp.status_code}): {queue_resp.text[:500]}")
                return False

            prompt_id = queue_resp.json()["prompt_id"]
            print(f"  Queued successfully! prompt_id: {prompt_id}")
        except Exception as e:
            print(f"  ERROR: Failed to queue: {e}")
            return False

    # Step 3: Poll for completion
    print("\n[Step 3] Polling for completion (timeout: 5 min)...")
    timeout = 300
    start = time.monotonic()

    async with httpx.AsyncClient(timeout=30.0) as client:
        while time.monotonic() - start < timeout:
            await asyncio.sleep(3)
            elapsed = time.monotonic() - start

            try:
                hist_resp = await client.get(f"{COMFYUI_URL}/history/{prompt_id}")
                history = hist_resp.json()

                if prompt_id not in history:
                    print(f"  Waiting... ({elapsed:.0f}s elapsed)", end="\r")
                    continue

                outputs = history[prompt_id].get("outputs", {})
                save_node = outputs.get("67", {})
                images = save_node.get("images", [])

                if not images:
                    print(f"\n  ERROR: No images in ComfyUI output")
                    print(f"  Full output: {json.dumps(outputs, indent=2)[:500]}")
                    return False

                img_meta = images[0]
                print(f"\n  Image generated! filename: {img_meta['filename']}")

                # Download the image
                img_url = (
                    f"{COMFYUI_URL}/view"
                    f"?filename={img_meta['filename']}"
                    f"&subfolder={img_meta.get('subfolder', '')}"
                    f"&type={img_meta.get('type', 'output')}"
                )

                img_resp = await client.get(img_url)
                if img_resp.status_code != 200:
                    print(f"  ERROR: Failed to download image (status {img_resp.status_code})")
                    return False

                # Save locally
                with open(OUTPUT_FILE, "wb") as f:
                    f.write(img_resp.content)

                size_kb = len(img_resp.content) / 1024
                print(f"  Saved to: {OUTPUT_FILE} ({size_kb:.1f} KB)")
                print(f"  Generation time: {elapsed:.1f}s")
                print(f"\n[RESULT] SUCCESS — Image generation works on port 8191!")
                return True

            except Exception as e:
                print(f"  Poll error: {e}")

    print(f"\n  ERROR: Timed out after {timeout}s")
    return False


if __name__ == "__main__":
    success = asyncio.run(test_image_generation())
    sys.exit(0 if success else 1)
