#!/usr/bin/env python3
"""
Test script to check if ComfyUI image generation is working.
Run: python3 test_comfyui.py
"""

import json
import random
import sys
import time
import requests

COMFYUI_URL = "http://110.93.240.151:8191"
PROMPT_TEXT = "A beautiful sunset over mountains, cinematic, no text, pure visual scene"

def build_workflow(prompt: str) -> dict:
    return {
        "6": {
            "inputs": {"text": prompt, "clip": ["38", 0]},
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


def main():
    print(f"=" * 60)
    print(f"ComfyUI Image Generation Test")
    print(f"URL: {COMFYUI_URL}")
    print(f"=" * 60)

    # ── Step 1: Check if ComfyUI is reachable ──
    print("\n[1] Checking ComfyUI connectivity...")
    try:
        r = requests.get(f"{COMFYUI_URL}/system_stats", timeout=5)
        if r.status_code == 200:
            stats = r.json()
            print(f"    ✓ ComfyUI is ONLINE")
            print(f"    System stats: {json.dumps(stats, indent=2)[:500]}")
        else:
            print(f"    ✗ ComfyUI returned HTTP {r.status_code}")
            print(f"    Response: {r.text[:300]}")
            return
    except requests.ConnectionError:
        print(f"    ✗ CANNOT CONNECT to {COMFYUI_URL}")
        print(f"    ComfyUI is not running or not reachable!")
        return
    except Exception as e:
        print(f"    ✗ Error: {e}")
        return

    # ── Step 2: Check queue status ──
    print("\n[2] Checking queue status...")
    try:
        r = requests.get(f"{COMFYUI_URL}/queue", timeout=5)
        queue = r.json()
        running = len(queue.get("queue_running", []))
        pending = len(queue.get("queue_pending", []))
        print(f"    Running: {running}, Pending: {pending}")
    except Exception as e:
        print(f"    ✗ Queue check failed: {e}")

    # ── Step 3: Queue image generation ──
    print(f"\n[3] Queueing image generation...")
    print(f"    Prompt: {PROMPT_TEXT[:80]}...")
    workflow = build_workflow(PROMPT_TEXT)

    try:
        r = requests.post(
            f"{COMFYUI_URL}/prompt",
            json={"prompt": workflow},
            timeout=30,
        )
        if r.status_code != 200:
            print(f"    ✗ Queue FAILED — HTTP {r.status_code}")
            print(f"    Response: {r.text[:500]}")
            return
        
        result = r.json()
        prompt_id = result.get("prompt_id")
        if not prompt_id:
            print(f"    ✗ No prompt_id in response: {result}")
            return
        print(f"    ✓ Queued! prompt_id = {prompt_id}")

    except Exception as e:
        print(f"    ✗ Queue request failed: {e}")
        return

    # ── Step 4: Poll for completion ──
    print(f"\n[4] Polling for completion (max 5 min)...")
    start = time.time()
    timeout = 300

    while time.time() - start < timeout:
        time.sleep(3)
        elapsed = int(time.time() - start)
        
        try:
            r = requests.get(f"{COMFYUI_URL}/history/{prompt_id}", timeout=10)
            history = r.json()
        except Exception as e:
            print(f"    [{elapsed}s] Poll error: {e}")
            continue

        if prompt_id not in history:
            print(f"    [{elapsed}s] Still processing...")
            continue

        # Check for errors
        status = history[prompt_id].get("status", {})
        if status.get("status_str") == "error":
            messages = status.get("messages", [])
            print(f"    ✗ ComfyUI ERROR!")
            for msg in messages:
                print(f"      {msg}")
            return

        outputs = history[prompt_id].get("outputs", {})
        save_node = outputs.get("67", {})
        images = save_node.get("images", [])

        if not images:
            print(f"    [{elapsed}s] No images in output yet...")
            print(f"    Outputs keys: {list(outputs.keys())}")
            if outputs:
                print(f"    Full outputs: {json.dumps(outputs, indent=2)[:500]}")
            continue

        # ── Step 5: Download the image ──
        img_meta = images[0]
        print(f"\n[5] Image generated!")
        print(f"    Filename: {img_meta.get('filename')}")
        print(f"    Subfolder: {img_meta.get('subfolder', '')}")
        print(f"    Type: {img_meta.get('type', 'output')}")
        print(f"    Time: {elapsed}s")

        img_url = (
            f"{COMFYUI_URL}/view"
            f"?filename={img_meta['filename']}"
            f"&subfolder={img_meta.get('subfolder', '')}"
            f"&type={img_meta.get('type', 'output')}"
        )
        print(f"    Download URL: {img_url}")

        try:
            img_resp = requests.get(img_url, timeout=30)
            if img_resp.status_code == 200:
                out_path = "/tmp/comfyui_test_image.png"
                with open(out_path, "wb") as f:
                    f.write(img_resp.content)
                print(f"    ✓ Image downloaded: {out_path} ({len(img_resp.content)} bytes)")
            else:
                print(f"    ✗ Download failed: HTTP {img_resp.status_code}")
        except Exception as e:
            print(f"    ✗ Download error: {e}")

        print(f"\n{'=' * 60}")
        print(f"RESULT: ComfyUI image generation is WORKING ✓")
        print(f"{'=' * 60}")
        return

    print(f"\n    ✗ TIMED OUT after {timeout}s — generation took too long")
    print(f"\n{'=' * 60}")
    print(f"RESULT: ComfyUI image generation TIMED OUT")
    print(f"{'=' * 60}")


if __name__ == "__main__":
    main()
