"""
Gemini AI service — generates presentation slides and an image prompt for a topic.

Ported from server.js generateContent() (lines 46-175).
"""

from __future__ import annotations

import json
import logging
import re

import httpx

from config import get_settings
from models.schemas import ContentResponse

logger = logging.getLogger(__name__)

# ── Prompt template (mirrors server.js) ───────────────────────────────────────

_PROMPT_TEMPLATE = """You are an AI that creates content for short animated presentation videos.
The user's topic or question is: "{topic}"

You must return a JSON object with exactly three keys:

1. "slides" — an array of EXACTLY {slide_count} short text descriptions.
   Each slide should be 1-2 sentences, max 30 words per slide.
   You MUST generate exactly {slide_count} slides. No more, no less.
   Cover the topic thoroughly: introduction, key points, examples, and conclusion.
   Keep them professional, educational, and easy to read.
   Do NOT use markdown, bullet points, or special characters.

2. "imagePrompts" — an array of EXACTLY {slide_count} image generation prompts.
   Each background description must be RELEVANT to the slide text.
   For example, if the slide mentions Python code, describe a futuristic computer screen or a snake-themed abstract data network.
   CRITICAL: Every image must contain absolutely NO text, NO words, NO letters, NO writing, NO typography.
   NEVER include the topic name, title, or any specific words from the slides in the image description.
   Describe only VISUAL SCENES (environments, objects, lighting) — never mention text content to display.
   IMPORTANT: Images must have SHARP FOCUS, clear details, vivid colors, high resolution. 
   Do NOT use bokeh, soft focus, blur, or shallow depth of field. Every prompt MUST include "sharp focus" and "high definition".
   Each image should be visually DISTINCT from the others.

3. "imagePrompt" — a single general prompt for an intro/outro background image that captures
   the overall topic visually. Same rules: no text, cinematic, 8K quality.
   NEVER put the topic title or any words in the image prompt — only describe the visual scene.

Return ONLY valid JSON, no extra text.

Example output for {slide_count} slides:
{{
  "slides": [
    "Python is a high-level programming language created by Guido van Rossum in 1991.",
    "It is known for its simple syntax and powers web dev, data science, and AI.",
    "Libraries like NumPy and Pandas make Python a top choice for data science."
  ],
  "imagePrompts": [
    "Cinematic aerial view of a modern tech office with holographic displays and warm ambient lighting, futuristic workspace, photorealistic, 8k quality, sharp focus, clear details, no text, no words, no letters",
    "Vibrant flowing data visualization with glowing blue and purple neural network connections on a dark background, sharp focus, vivid colors, photorealistic, 8k, no text, no words, no letters",
    "Detailed 3D bar charts and colorful pie charts floating in a digital space with neon glow, data analytics concept, cinematic lighting, sharp focus, 8k quality, no text, no words, no letters"
  ],
  "imagePrompt": "Cinematic close-up of a modern laptop with glowing code reflections, neon blue and green lighting, sharp focus, clear details, dark tech environment, photorealistic, 8k quality, no text, no words, no letters"
}}"""


# ── JSON extraction helpers ───────────────────────────────────────────────────

def _extract_json_object(text: str) -> dict | None:
    """Find a balanced JSON object in *text* and parse it."""
    start = text.find("{")
    if start == -1:
        return None
    depth = 0
    for i in range(start, len(text)):
        if text[i] == "{":
            depth += 1
        elif text[i] == "}":
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(text[start : i + 1])
                except json.JSONDecodeError:
                    return None
    return None


def _extract_json_array(text: str) -> list | None:
    """Find a balanced JSON array in *text* and parse it."""
    start = text.find("[")
    if start == -1:
        return None
    depth = 0
    for i in range(start, len(text)):
        if text[i] == "[":
            depth += 1
        elif text[i] == "]":
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(text[start : i + 1])
                except json.JSONDecodeError:
                    return None
    return None


# ── Public API ────────────────────────────────────────────────────────────────

async def _call_gemini(topic: str, slide_count: int, temperature: float = 0.7) -> str:
    """Make a Gemini API call with retry + exponential backoff for 429s."""
    import asyncio as _asyncio

    settings = get_settings()
    prompt = _PROMPT_TEMPLATE.format(topic=topic, slide_count=slide_count)

    max_retries = 5
    base_delay = 2  # seconds

    async with httpx.AsyncClient(timeout=60.0) as client:
        for attempt in range(max_retries):
            resp = await client.post(
                settings.gemini_url,
                json={
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": {
                        "temperature": temperature,
                        "maxOutputTokens": 2048,
                    },
                },
            )

            if resp.status_code == 429:
                delay = base_delay * (2 ** attempt)  # 2, 4, 8, 16, 32s
                logger.warning(
                    "[gemini] Rate limited (429) — retrying in %ds (attempt %d/%d)",
                    delay, attempt + 1, max_retries,
                )
                await _asyncio.sleep(delay)
                continue

            if resp.status_code != 200:
                raise RuntimeError(f"Gemini API error ({resp.status_code}): {resp.text[:500]}")

            data = resp.json()
            return (
                data.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [{}])[0]
                .get("text", "")
            )

    raise RuntimeError(f"Gemini API rate limited after {max_retries} retries")


def _pad_slides(slides: list[str], image_prompts: list[str], target: int, topic: str) -> tuple[list[str], list[str]]:
    """Pad slides to reach *target* count by splitting long slides or adding supplementary ones."""
    if len(slides) >= target:
        return slides, image_prompts

    logger.warning("[gemini] Only %d slides, need %d — padding", len(slides), target)

    # Supplementary slide templates to fill gaps
    fillers = [
        f"Let's explore more about {topic} and its real-world impact.",
        f"Here are the key benefits and advantages of {topic}.",
        f"Understanding the core principles behind {topic} is essential.",
        f"The future of {topic} holds exciting possibilities and innovations.",
        f"In summary, {topic} continues to shape our world in meaningful ways.",
        f"Experts agree that {topic} will remain important for years to come.",
        f"{topic} has practical applications in many industries today.",
        f"Learning about {topic} opens doors to new opportunities.",
    ]

    while len(slides) < target:
        idx = len(slides) - 1  # use fillers in order
        filler = fillers[idx % len(fillers)]
        slides.append(filler)
        image_prompts.append(
            f'Cinematic background for: "{filler[:80]}". '
            f"Unique visual scene, sharp focus, clear details, photorealistic, 8k quality, "
            f"no text, no words, no letters, no writing, no typography."
        )

    logger.info("[gemini] Padded to %d slides", len(slides))
    return slides, image_prompts


async def generate_content(topic: str, slide_count: int = 6) -> ContentResponse:
    """
    Call Gemini to produce slides + image prompt for *topic*.

    Falls back gracefully through multiple parsing strategies just like
    the original Node.js implementation.  Retries once if slide count is
    too low, then pads as a last resort.
    """
    settings = get_settings()

    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    logger.info("[gemini] Generating content for: %r (need %d slides)", topic, slide_count)

    raw_text = await _call_gemini(topic, slide_count)
    logger.info("[gemini] Raw response (first 600 chars): %s", raw_text[:600])

    # Strip markdown code fences
    cleaned = re.sub(r"```json\s*", "", raw_text, flags=re.IGNORECASE)
    cleaned = re.sub(r"```\s*", "", cleaned).strip()

    # ── Strategy 1: parse full JSON object {"slides": [...], "imagePrompts": [...], "imagePrompt": "..."} ──
    parsed = _extract_json_object(cleaned)
    if parsed:
        slides = parsed.get("slides", [])
        image_prompt = parsed.get("imagePrompt", "")
        image_prompts = parsed.get("imagePrompts", [])
        if isinstance(slides, list) and len(slides) > 0:
            # Ensure image_prompts matches slide count
            if not isinstance(image_prompts, list) or len(image_prompts) != len(slides):
                # Generate fallback per-slide prompts from the general prompt
                image_prompts = [
                    f'Cinematic background for slide about: "{s[:80]}". '
                    f"Unique visual scene, sharp focus, clear details, photorealistic, 8k quality, "
                    f"no text, no words, no letters, no writing, no typography."
                    for s in slides
                ]
            # ── Enforce slide count ──
            if len(slides) > slide_count:
                logger.info(
                    "[gemini] Got %d slides, trimming to %d",
                    len(slides), slide_count,
                )
                slides = slides[:slide_count]
                image_prompts = image_prompts[:slide_count]
            if len(slides) < slide_count:
                logger.warning(
                    "[gemini] Got %d slides, need %d — retrying with higher temperature",
                    len(slides), slide_count,
                )
                try:
                    retry_text = await _call_gemini(topic, slide_count, temperature=0.9)
                    retry_cleaned = re.sub(r"```json\s*", "", retry_text, flags=re.IGNORECASE)
                    retry_cleaned = re.sub(r"```\s*", "", retry_cleaned).strip()
                    retry_parsed = _extract_json_object(retry_cleaned)
                    if retry_parsed:
                        retry_slides = retry_parsed.get("slides", [])
                        retry_prompts = retry_parsed.get("imagePrompts", [])
                        if isinstance(retry_slides, list) and len(retry_slides) > len(slides):
                            slides = retry_slides
                            image_prompts = retry_prompts if isinstance(retry_prompts, list) else image_prompts
                            image_prompt = retry_parsed.get("imagePrompt", image_prompt)
                            logger.info("[gemini] Retry got %d slides", len(slides))
                except Exception as retry_exc:
                    logger.warning("[gemini] Retry failed: %s", retry_exc)

                # Last resort: pad to target count
                slides, image_prompts = _pad_slides(slides, image_prompts, slide_count, topic)

            # Ensure image_prompts matches final slide count
            if not isinstance(image_prompts, list) or len(image_prompts) != len(slides):
                image_prompts = [
                    f'Cinematic background for slide about: "{s[:80]}". '
                    f"Unique visual scene, sharp focus, clear details, photorealistic, 8k quality, "
                    f"no text, no words, no letters, no writing, no typography."
                    for s in slides
                ]

            logger.info(
                "[gemini] Final: %d slides + %d per-slide prompts",
                len(slides), len(image_prompts),
            )
            return ContentResponse(
                slides=slides,
                image_prompt=image_prompt,
                image_prompts=image_prompts,
            )

    # ── Strategy 2: parse bare JSON array ──
    arr = _extract_json_array(cleaned)
    if arr and isinstance(arr, list) and len(arr) > 0:
        fallback_prompt = (
            f'Cinematic professional background for a presentation about "{topic}". '
            "Modern environment, sharp focus, clear details, vivid colors, photorealistic, 8k quality."
        )
        fallback_prompts = [
            f'Cinematic background for: "{s[:80]}". '
            f"Unique visual scene, sharp focus, clear details, photorealistic, 8k, "
            f"no text, no words, no letters."
            for s in arr
        ]
        logger.info("[gemini] Fallback: %d slides from array, generated per-slide prompts", len(arr))
        return ContentResponse(
            slides=arr,
            image_prompt=fallback_prompt,
            image_prompts=fallback_prompts,
        )

    # ── Strategy 3: sentence splitting ──
    sentences = [s.strip() for s in re.split(r"\.\s+", cleaned) if len(s.strip()) > 10]
    if sentences:
        slides = [s.strip('"').replace("\n", " ") + "." for s in sentences[:5]]
        fallback_prompt = (
            f'Cinematic professional background for a presentation about "{topic}". '
            "Modern environment, sharp focus, clear details, vivid colors, photorealistic, 8k quality."
        )
        fallback_prompts = [
            f'Cinematic background for: "{s[:80]}". '
            f"Unique visual scene, sharp focus, clear details, 8k, no text, no words."
            for s in slides
        ]
        logger.info("[gemini] Last-resort: %d slides from sentences", len(slides))
        return ContentResponse(
            slides=slides,
            image_prompt=fallback_prompt,
            image_prompts=fallback_prompts,
        )

    raise RuntimeError("Could not parse Gemini response into slides")
