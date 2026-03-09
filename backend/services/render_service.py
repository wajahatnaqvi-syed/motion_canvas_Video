"""
Render orchestration service — ties together Gemini → ComfyUI → Node.js Renderer.

This is the background task that runs the full pipeline for a render job.

Architecture:
  - FastAPI (this) handles: Gemini AI, ComfyUI images, variables.json, job tracking
  - Node.js (port 4000) handles: Vite, Puppeteer, FFmpeg — render only
"""

from __future__ import annotations

import asyncio
import json
import logging
from pathlib import Path

import httpx

from config import get_settings
from models.schemas import JobStatus, TopicRequest
from services.gemini_service import generate_content
from services.comfyui_service import generate_image, generate_image_batch
from services.tts_service import generate_narration
from utils.job_store import job_store

logger = logging.getLogger(__name__)

RENDER_SERVICE_URL = "http://localhost:4000"

# ── Animation timing constants (must match src/scenes/example.tsx) ────────────
# These define the blocking durations of each animation phase.
# Background image fade-in: bgRef.toPromise() + bgRef.opacity(1,1) = 1.0s
# Only runs when backgroundImage is set (which is always for generated content).
BGIMAGE_BLOCKING_TIME = 1.0
# Intro: overlay(0.5) + rings(max(1.0,1.2,delay(0.2)+1.4)=1.6) + title(max(0.5,delay(0.15)+0.6,delay(0.35)+0.5)=0.85) + corners(0.4) + waitFor(2.0) = 5.35s
INTRO_BLOCKING_TIME = 5.35
# Per-slide background crossfade: yield* newBgRef.opacity(1, 0.6) = 0.6s
# This happens BEFORE each slide's transition when bgImages[i] is set.
SLIDE_BG_CROSSFADE_TIME = 0.6
# Per-slide transition (first slide i=0): yield* all(exit 1.0s, delay(0.25)+enter 1.0s) = 1.25s
SLIDE_TRANSITION_TIME_FIRST = 1.25
# Per-slide transition (slides i>0): yield* all(exit 1.0s, delay(0.25)+enter 1.6s) = 1.85s
SLIDE_TRANSITION_TIME_REST = 1.85
# Per-slide reveal: yield* all(bar 0.5s, delay(0.1)+text 0.5s, delay(0.2)+counter 0.3s)
#   = max(0.5, 0.6, 0.5) = 0.6s
SLIDE_REVEAL_TIME = 0.6
# Text fades in at delay(0.1) inside the reveal block
TEXT_APPEAR_DELAY = 0.1
# Outro: exit(max(0.9, 0.3+0.7)=1.0s) + ring(0.8s) + title(max(0.6,0.7,0.7,0.8)=0.8s) + waitFor(3.0s) = 5.6s
OUTRO_BLOCKING_TIME = 5.6

# Canonical sample rate — 48 kHz gives integer samples-per-frame at 30 fps
# (48000 / 30 = 1600 samples/frame) which eliminates frame-boundary rounding.
AUDIO_SAMPLE_RATE = 48000


def _generate_silence_wav(
    filepath: str, duration_ms: int, sample_rate: int = AUDIO_SAMPLE_RATE,
) -> None:
    """Write exact silence as mono 16-bit PCM WAV.

    Sample count is ``round(duration_ms * sample_rate / 1000)`` — computed
    from integer ms so there is zero cumulative float drift."""
    import wave as _wave

    num_samples = round(duration_ms * sample_rate / 1000)
    with _wave.open(filepath, "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)  # 16 bit
        wf.setframerate(sample_rate)
        wf.writeframes(b"\x00\x00" * num_samples)


def _probe_duration_ms(filepath: str) -> int:
    """Probe audio duration via ffprobe.  Returns **integer** milliseconds."""
    import subprocess as _sp

    cmd = [
        "ffprobe", "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        filepath,
    ]
    out = _sp.check_output(cmd, timeout=10).decode().strip()
    return round(float(out) * 1000)


async def _create_timed_audio(
    job_id: str,
    slide_audio_files: list[str],
    slide_durations: list[float],
    output_dir: Path,
) -> tuple[str | None, list[float]]:
    """Build a single deterministically-synced audio track for the video.

    **Sync strategy** (replaces the old ``adelay + amix`` approach):

    1. Normalise every slide audio to 48 kHz / mono / PCM-s16le WAV.
    2. Compute each slide's audio-start in **integer ms** from a master
       timeline that uses the same constants as the TSX animation.
    3. Generate exact-sample-count silence WAV segments for every gap
       (via Python ``wave`` module — no FFmpeg rounding).
    4. Concatenate all segments with the FFmpeg **concat demuxer**
       (gapless, no filter graph, no mixing).

    **Why this prevents drift:**
    • All timing uses integer ms — no cumulative float rounding.
    • Silence is sample-exact (``round(ms * 48000 / 1000)`` samples).
    • Concat demuxer introduces zero extra samples (unlike amix/adelay).
    • Single sample rate (48 kHz) — no implicit resampling anywhere.
    """
    import subprocess

    audio_dir = output_dir / "audio"
    audio_dir.mkdir(exist_ok=True)
    settings = get_settings()

    # ── 1. Resolve paths & resample to 48 kHz WAV ────────────────────────
    resolved: list[str | None] = []
    normalised: list[str | None] = []
    real_dur_ms: list[int] = []

    for i, af in enumerate(slide_audio_files):
        if not af:
            resolved.append(None)
            normalised.append(None)
            real_dur_ms.append(0)
            continue

        abs_path = str(Path(settings.render_worker_dir) / af.lstrip("/"))
        if not Path(abs_path).exists():
            logger.warning("[sync:%s] audio not found: %s", job_id, abs_path)
            resolved.append(None)
            normalised.append(None)
            real_dur_ms.append(0)
            continue

        resolved.append(abs_path)

        # Probe real duration (may differ slightly from TTS-reported value)
        try:
            dur = _probe_duration_ms(abs_path)
        except Exception as exc:
            logger.warning("[sync:%s] ffprobe slide %d: %s", job_id, i, exc)
            dur = round(slide_durations[i] * 1000) if i < len(slide_durations) else 5000
        real_dur_ms.append(dur)

        # Resample to 48 kHz mono WAV — single source-of-truth sample rate
        norm_path = str(audio_dir / f"slide_{i}_48k.wav")
        try:
            subprocess.run(
                [
                    "ffmpeg", "-y", "-i", abs_path,
                    "-ar", str(AUDIO_SAMPLE_RATE), "-ac", "1",
                    "-c:a", "pcm_s16le", norm_path,
                ],
                capture_output=True, timeout=30, check=True,
            )
            # Re-probe after resample for exact sample-accurate duration
            real_dur_ms[i] = _probe_duration_ms(norm_path)
            normalised.append(norm_path)
        except Exception as exc:
            logger.warning("[sync:%s] resample slide %d failed: %s", job_id, i, exc)
            normalised.append(None)
            real_dur_ms[i] = 0

    if not any(normalised):
        logger.warning("[sync:%s] no usable audio — skipping timed audio", job_id)
        return None, slide_durations

    # ── 2. Build sync manifest (integer ms — ONE source of truth) ────────
    BGIMAGE_MS    = round(BGIMAGE_BLOCKING_TIME * 1000)          # 1000
    INTRO_MS      = round(INTRO_BLOCKING_TIME * 1000)            # 5350
    BG_CROSS_MS   = round(SLIDE_BG_CROSSFADE_TIME * 1000)        # 600
    TRANSITION_FIRST_MS = round(SLIDE_TRANSITION_TIME_FIRST * 1000)  # 1250
    TRANSITION_REST_MS  = round(SLIDE_TRANSITION_TIME_REST * 1000)   # 1850
    REVEAL_MS     = round(SLIDE_REVEAL_TIME * 1000)              # 600
    TEXT_DELAY_MS = round(TEXT_APPEAR_DELAY * 1000)               # 100
    # Total fixed pre-slide time: bgImage(1s) + intro(5.35s) = 6.35s
    PRE_SLIDE_MS  = BGIMAGE_MS + INTRO_MS

    def _transition_ms(slide_idx: int) -> int:
        """Return transition duration for a given slide index."""
        return TRANSITION_FIRST_MS if slide_idx == 0 else TRANSITION_REST_MS

    manifest_slides: list[dict] = []
    cumulative_ms = 0

    for i in range(len(slide_audio_files)):
        if i == 0:
            # First audio is the topic — plays right at the start of the video
            audio_start = 200  # 0.2s into the video (tiny delay for smooth start)
        else:
            # Slide audio — starts when text begins appearing (at TEXT_DELAY_MS into reveal)
            audio_start = PRE_SLIDE_MS + cumulative_ms + BG_CROSS_MS + _transition_ms(i - 1) + TEXT_DELAY_MS
        dur = real_dur_ms[i]
        hold_ms = round(slide_durations[i] * 1000) if i < len(slide_durations) else 5000

        # Use real probed duration as hold time so animation and audio
        # share the exact same ground truth — prevents cumulative drift.
        effective_hold_ms = dur if dur > 0 else hold_ms

        manifest_slides.append({
            "id": f"s{i}",
            "audioPath": normalised[i] or "",
            "audioStartMs": audio_start,
            "audioDurationMs": dur,
            "audioEndMs": audio_start + dur,
            "textStartMs": audio_start,       # text and audio aligned by design
            "textStartFrame": round(audio_start * 30 / 1000),
            "holdMs": effective_hold_ms,
        })
        # Per-slide total blocking: bgCrossfade + transition + reveal + hold
        # Only accumulate for actual content slides (not the topic at i==0)
        if i > 0:
            cumulative_ms += BG_CROSS_MS + _transition_ms(i - 1) + REVEAL_MS + effective_hold_ms

    # Calculate total video duration (approximate — render determines exact)
    total_video_ms = PRE_SLIDE_MS + cumulative_ms + round(OUTRO_BLOCKING_TIME * 1000)

    manifest = {
        "fps": 30,
        "sampleRate": AUDIO_SAMPLE_RATE,
        "bgImageMs": BGIMAGE_MS,
        "introMs": INTRO_MS,
        "transitionFirstMs": TRANSITION_FIRST_MS,
        "transitionRestMs": TRANSITION_REST_MS,
        "revealMs": REVEAL_MS,
        "textDelayMs": TEXT_DELAY_MS,
        "totalVideoMs": total_video_ms,
        "slides": manifest_slides,
    }
    manifest_path = audio_dir / "sync_manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    logger.info("[sync:%s] manifest → %s", job_id, manifest_path)

    # ── 3. Build segment list: [silence, audio, silence, audio, …] ───────
    segments: list[str] = []
    cursor_ms = 0  # current position in the output timeline

    for i, slide in enumerate(manifest_slides):
        if normalised[i] is None:
            continue

        gap_ms = slide["audioStartMs"] - cursor_ms
        if gap_ms > 0:
            sil_path = str(audio_dir / f"_sil_{i}.wav")
            _generate_silence_wav(sil_path, gap_ms, AUDIO_SAMPLE_RATE)
            segments.append(sil_path)
            cursor_ms += gap_ms

        segments.append(normalised[i])
        cursor_ms += slide["audioDurationMs"]

    if not segments:
        return None, slide_durations

    # Trailing silence so audio length ≥ video length
    trail_ms = total_video_ms - cursor_ms
    if trail_ms > 0:
        trail_path = str(audio_dir / "_sil_trail.wav")
        _generate_silence_wav(trail_path, trail_ms, AUDIO_SAMPLE_RATE)
        segments.append(trail_path)

    # ── 4. Gapless concat → timed_master.wav ─────────────────────────────
    concat_txt = str(audio_dir / "_concat.txt")
    with open(concat_txt, "w") as fh:
        for seg in segments:
            fh.write(f"file '{seg}'\n")

    timed_path = str(audio_dir / "timed_master.wav")
    cmd = [
        "ffmpeg", "-y",
        "-f", "concat", "-safe", "0", "-i", concat_txt,
        "-c:a", "pcm_s16le",
        "-ar", str(AUDIO_SAMPLE_RATE),
        "-ac", "1",
        timed_path,
    ]
    logger.info(
        "[sync:%s] concat %d segments → timed_master.wav", job_id, len(segments),
    )
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if result.returncode != 0:
        logger.error(
            "[sync:%s] concat failed: %s",
            job_id, result.stderr[-500:] if result.stderr else "unknown",
        )
        return None

    # ── 5. Verify & log sync report ──────────────────────────────────────
    try:
        master_dur_ms = _probe_duration_ms(timed_path)
    except Exception:
        master_dur_ms = 0

    logger.info("[sync:%s] ── Sync Report ──", job_id)
    for s in manifest_slides:
        logger.info(
            "[sync:%s]   %s  audio@%5d ms  text@%5d ms  dur=%d ms  drift=0 ms (by construction)",
            job_id, s["id"], s["audioStartMs"], s["textStartMs"], s["audioDurationMs"],
        )
    logger.info(
        "[sync:%s] total_video ≈ %d ms   master_audio = %d ms",
        job_id, total_video_ms, master_dur_ms,
    )
    logger.info("[sync:%s] ── End Report ──", job_id)

    # Tidy temp files (keep manifest + timed_master only)
    for seg in segments:
        if "/_sil_" in seg:
            try:
                Path(seg).unlink(missing_ok=True)
            except Exception:
                pass
    # Clean normalised per-slide WAVs — they're baked into timed_master now
    for n in normalised:
        if n:
            try:
                Path(n).unlink(missing_ok=True)
            except Exception:
                pass
    try:
        Path(concat_txt).unlink(missing_ok=True)
    except Exception:
        pass

    # Return real probed durations (in seconds) so the caller can write
    # them into variables.json — this is the single source of truth.
    real_durations_sec = [ms / 1000.0 for ms in real_dur_ms]
    logger.info("[sync:%s] timed audio created: %s", job_id, timed_path)
    return timed_path, real_durations_sec


# Duration presets: maps target seconds → { slides, slideHold, introHold, outroHold, bgAnim }
# Animation overhead per video:
#   fixed = bgImage(1.0s) + intro(3.6s) + outro(5.3s) = 9.9s
#   per slide = bgCrossfade(0.6s) + transition(0.72s) + reveal(0.55s) = 1.87s
# So N slides need: 9.9 + N*1.87 + N*holdTime seconds.
# Note: for short durations the actual video may exceed the target
# because each slide is guaranteed a minimum 3s hold time.
DURATION_CONFIG = {
    3:   {"slides": 1,  "slideHold": 1.5, "introHold": 0.2, "outroHold": 0.2, "bgAnim": 5},
    10:  {"slides": 3,  "slideHold": 3,   "introHold": 0.3, "outroHold": 0.3, "bgAnim": 30},
    20:  {"slides": 3,  "slideHold": 3,   "introHold": 1,   "outroHold": 1.5, "bgAnim": 30},
    30:  {"slides": 3,  "slideHold": 5,   "introHold": 1,   "outroHold": 2,   "bgAnim": 40},
    60:  {"slides": 5,  "slideHold": 7,   "introHold": 2,   "outroHold": 3,   "bgAnim": 75},
    120: {"slides": 10, "slideHold": 10,  "introHold": 3,   "outroHold": 4,   "bgAnim": 135},
}


def get_duration_config(duration: int) -> dict:
    """Return timing config for the given target duration (seconds)."""
    if duration in DURATION_CONFIG:
        return DURATION_CONFIG[duration]
    # Fallback: pick closest preset
    closest = min(DURATION_CONFIG.keys(), key=lambda k: abs(k - duration))
    return DURATION_CONFIG[closest]


async def run_render_pipeline(job_id: str, request: TopicRequest) -> None:
    """
    Full render pipeline executed as a FastAPI BackgroundTask.

    Steps:
      1. Generate content via Gemini (if no slides provided)
      2. Generate image via ComfyUI (unless skip_image)
      3. Write variables.json for Motion Canvas
      4. Call Node.js render service (Vite + Puppeteer + FFmpeg)
    """
    settings = get_settings()

    try:
        # Clean stale audio files from previous renders to avoid confusion
        audio_dir = settings.output_dir / "audio"
        if audio_dir.exists():
            import shutil
            shutil.rmtree(audio_dir)
            logger.info("[render:%s] Cleaned stale audio directory", job_id)

        slides: list[str] = list(request.slides) if request.slides else []
        image_prompt: str = ""
        image_prompts: list[str] = []
        background_image: str = ""
        slide_backgrounds: list[str] = []
        timing = get_duration_config(request.duration)

        # If user provided more slides than the duration preset expects,
        # auto-adjust to the closest duration that supports that many slides
        # instead of silently trimming slides.
        if slides and len(slides) > timing["slides"]:
            # Find the smallest duration preset that supports the user's slide count
            best_dur = None
            for dur_key in sorted(DURATION_CONFIG.keys()):
                if DURATION_CONFIG[dur_key]["slides"] >= len(slides):
                    best_dur = dur_key
                    break
            if best_dur and best_dur != request.duration:
                logger.info(
                    "[render:%s] User provided %d slides (duration %ds supports %d) "
                    "→ auto-adjusting to %ds duration",
                    job_id, len(slides), request.duration, timing["slides"], best_dur,
                )
                timing = get_duration_config(best_dur)
            else:
                # Use the largest preset if no preset fits
                largest = max(DURATION_CONFIG.keys())
                logger.info(
                    "[render:%s] User provided %d slides — using %ds duration config",
                    job_id, len(slides), largest,
                )
                timing = get_duration_config(largest)

        # ── Step 1: Gemini content generation ─────────────────────────────
        if not slides:
            await job_store.update_job(
                job_id,
                status=JobStatus.GENERATING_CONTENT,
                progress=10,
                current_step="Generating content with AI …",
            )
            logger.info("[render:%s] Generating content via Gemini …", job_id)

            try:
                content = await generate_content(request.topic, slide_count=timing["slides"])
                slides = content.slides
                image_prompt = content.image_prompt
                image_prompts = content.image_prompts
                logger.info(
                    "[render:%s] Gemini returned %d slides, %d per-slide prompts",
                    job_id, len(slides), len(image_prompts),
                )
            except Exception as exc:
                logger.warning("[render:%s] Gemini failed: %s", job_id, exc)
                slides = [request.topic]  # fallback

        await job_store.update_job(job_id, slides_count=len(slides), progress=25)

        # ── Step 2: ComfyUI image generation (per-slide + intro) ─────────────
        # Always generate background images — never skip, regardless of skip_image flag.
        # Clean old slide background images from public/ to free disk space.
        # Previous renders may have left slide_bg_*.png files that are no longer needed.
        try:
            for old_bg in settings.public_dir.glob("slide_bg_*.png"):
                old_bg.unlink(missing_ok=True)
                logger.info("[render:%s] Cleaned old background: %s", job_id, old_bg.name)
            old_main = settings.public_dir / "background.png"
            if old_main.exists():
                old_main.unlink(missing_ok=True)
                logger.info("[render:%s] Cleaned old background.png", job_id)
        except Exception as exc:
            logger.warning("[render:%s] Could not clean old backgrounds: %s", job_id, exc)

        await job_store.update_job(
            job_id,
            status=JobStatus.GENERATING_IMAGE,
            progress=30,
            current_step="Generating background images …",
        )

        actual_slides_count = len(slides)

        # Build per-slide prompts (fall back to generic ones)
        # Flux 2 has NO negative prompt — the only way to suppress text in
        # generated images is to put the instruction at the BEGINNING of the
        # positive prompt where the model pays the most attention.
        anti_text_prefix = (
            "((no text)), ((no words)), ((no letters)), ((no writing)), ((no typography)), "
            "((no numbers)), ((no signs)), ((no labels)), ((no watermarks)), ((no logos)), "
            "((no captions)), ((no titles)), ((no subtitles)), ((no headings)), "
            "Pure visual photograph with zero text of any kind. "
        )
        anti_text_suffix = (
            ". CRITICAL: The image must contain absolutely NO text, NO words, NO letters, "
            "NO numbers, NO writing, NO typography, NO signs, NO labels anywhere in the image. "
            "Only visual elements, no readable content."
        )

        def _clean_prompt(p: str) -> str:
            """Remove blur keywords, quoted text that AI might render, and normalize."""
            import re as _re
            for w in ['bokeh', 'shallow depth of field', 'blurred', 'blurry',
                      'out of focus', 'bokeh background', 'abstract soft']:
                p = p.replace(w, 'sharp detail')
            # Remove quoted strings — AI models often render quoted text as visible text
            p = _re.sub(r'"[^"]+"', '', p)
            p = _re.sub(r"'[^']+'", '', p)
            return _re.sub(r'\s+', ' ', p).strip()

        def _build_image_prompt(description: str) -> str:
            """Wrap a scene description with anti-text prefix + suffix."""
            return anti_text_prefix + _clean_prompt(description) + anti_text_suffix

        def _extract_visual_concept(text: str) -> str:
            """Turn slide text into an abstract visual concept without any words that
            Flux 2 could render as visible text in the generated image."""
            import re as _re
            # Strip everything that isn't a bare noun/adjective concept
            # Remove articles, pronouns, verbs, connectors, numbers
            stop = {'the','a','an','is','are','was','were','be','been','being',
                    'have','has','had','do','does','did','will','shall','would',
                    'could','should','may','might','can','must','it','its','this',
                    'that','these','those','of','in','to','for','with','on','at',
                    'by','from','as','into','through','during','before','after',
                    'above','below','between','and','but','or','nor','not','no',
                    'so','yet','both','either','neither','each','every','all',
                    'any','few','more','most','other','some','such','than','too',
                    'very','just','also','how','what','when','where','which','who',
                    'whom','why','if','then','because','since','while','about',
                    'we','they','them','our','your','his','her','using','used',
                    'uses','make','makes','made','enable','enables','across',
                    'over','under','up','down','out','off','only'}
            words = _re.sub(r'[^a-zA-Z\s]', '', text.lower()).split()
            concepts = [w for w in words if w not in stop and len(w) > 2]
            # Take at most 5 concept words to keep it abstract
            return ' '.join(concepts[:5]) if concepts else 'technology'

        slide_prompts: list[str] = []
        for i, slide_text in enumerate(slides):
            if i < len(image_prompts) and image_prompts[i]:
                slide_prompts.append(_build_image_prompt(image_prompts[i]))
            else:
                # Extract abstract visual concepts — never pass raw text to Flux 2
                concept = _extract_visual_concept(slide_text)
                slide_prompts.append(_build_image_prompt(
                    f'Cinematic professional photorealistic background scene related to {concept}. '
                    f'Sharp focus, clear details, vivid colors, 8k quality, well-lit scene'
                ))

        # Build intro prompt — visually related to the topic
        intro_concept = _extract_visual_concept(request.topic)
        intro_prompt = _build_image_prompt(
            image_prompt or (
                f'Cinematic professional photorealistic background scene related to {intro_concept}. '
                f'Modern environment, sharp focus, clear details, '
                f'vivid colors, 8k quality, well-lit, detailed scene'
            )
        )

        # Generate intro image first
        logger.info("[render:%s] Generating intro background …", job_id)
        try:
            background_image = await generate_image(intro_prompt, filename="background")
            await job_store.update_job(job_id, image_url=background_image)
            logger.info("[render:%s] Intro image: %s", job_id, background_image)
        except Exception as exc:
            logger.error("[render:%s] Intro image FAILED: %s", job_id, exc)
            # Fall back to existing background.png from a previous render
            fallback_bg = settings.public_dir / "background.png"
            if fallback_bg.exists():
                background_image = "/background.png"
                logger.info("[render:%s] Using existing background.png as fallback", job_id)

        # Generate per-slide backgrounds in batch
        await job_store.update_job(
            job_id,
            progress=35,
            current_step=f"Generating {actual_slides_count} slide backgrounds …",
        )
        logger.info(
            "[render:%s] Generating %d slide backgrounds via batch …",
            job_id, actual_slides_count,
        )
        try:
            slide_filenames = [f"slide_bg_{i}" for i in range(actual_slides_count)]
            slide_backgrounds = await generate_image_batch(
                slide_prompts, slide_filenames
            )
            successful = sum(1 for bg in slide_backgrounds if bg)
            logger.info(
                "[render:%s] Slide backgrounds: %d/%d generated",
                job_id, successful, actual_slides_count,
            )
            # Fill in any failed slots with the intro background
            for i in range(len(slide_backgrounds)):
                if not slide_backgrounds[i] and background_image:
                    slide_backgrounds[i] = background_image
        except Exception as exc:
            logger.error(
                "[render:%s] Batch image gen failed: %s — using intro image for all",
                job_id, exc,
            )
            slide_backgrounds = [background_image] * actual_slides_count

        await job_store.update_job(job_id, progress=50)

        # ── Calculate timing (needed for TTS and variables.json) ──────────
        actual_slides = len(slides)

        # These must match the ACTUAL animation durations in example.tsx.
        # bgImage = yield*(opacity(1,1)) = 1.0s
        # intro = ring(1.2) + corners(0.4) + waitFor(2.0) = 3.6s
        # outro = exit(0.7) + ring(0.8) + title(0.8) + waitFor(3.0) = 5.3s
        # per slide = bgCrossfade(0.6) + transition(0.72) + reveal(0.55) + hold
        BGIMAGE_TOTAL = BGIMAGE_BLOCKING_TIME         # 1.0s
        INTRO_TOTAL = INTRO_BLOCKING_TIME              # 5.35s
        OUTRO_TOTAL = OUTRO_BLOCKING_TIME              # 5.6s
        # First slide overhead differs from rest (transition 1.25s vs 1.85s)
        FIRST_SLIDE_OVERHEAD = SLIDE_BG_CROSSFADE_TIME + SLIDE_TRANSITION_TIME_FIRST + SLIDE_REVEAL_TIME  # 2.45s
        OTHER_SLIDE_OVERHEAD = SLIDE_BG_CROSSFADE_TIME + SLIDE_TRANSITION_TIME_REST + SLIDE_REVEAL_TIME   # 3.05s

        fixed_time = BGIMAGE_TOTAL + INTRO_TOTAL + OUTRO_TOTAL
        slide_overheads = FIRST_SLIDE_OVERHEAD + max(0, actual_slides - 1) * OTHER_SLIDE_OVERHEAD if actual_slides > 0 else 0
        available_for_holds = request.duration - fixed_time - slide_overheads
        slide_hold = max(3.0, available_for_holds / max(actual_slides, 1))
        # If the requested duration is too short for the number of slides,
        # the actual video will be longer than requested — that's OK.
        actual_duration = fixed_time + slide_overheads + actual_slides * slide_hold
        bg_anim = max(request.duration, actual_duration) + 15
        if actual_duration > request.duration + 5:
            logger.warning(
                "[render:%s] Requested %ds but %d slides need %.1fs minimum "
                "(slideHold=%.1fs) — video will be %.1fs",
                job_id, request.duration, actual_slides, actual_duration,
                slide_hold, actual_duration,
            )

        logger.info(
            "[render:%s] Duration calc: target=%ds, slides=%d, slideHold=%.1fs, "
            "bgImage=%.1fs, intro=%.1fs, outro=%.1fs, perSlideOverhead=%.2fs, bgAnim=%ds",
            job_id, request.duration, actual_slides, slide_hold,
            BGIMAGE_TOTAL, INTRO_TOTAL, OUTRO_TOTAL,
            FIRST_SLIDE_OVERHEAD if actual_slides == 1 else OTHER_SLIDE_OVERHEAD, bg_anim,
        )

        # ── Step 2.5: Generate TTS narration ──────────────────────────────
        slide_audio_files: list[str] = []
        slide_durations: list[float] = []
        master_audio_path: str | None = None
        
        if not request.skip_audio:
            await job_store.update_job(
                job_id,
                status=JobStatus.GENERATING_AUDIO,
                progress=52,
                current_step="Generating voice narration …",
            )
            logger.info("[render:%s] Generating TTS narration for %d slides …", job_id, actual_slides)

            try:
                # Add topic as first "slide" to be spoken at the beginning
                slides_with_topic = [request.topic] + slides
                slide_audio_files, slide_durations, master_audio_path = await generate_narration(slides_with_topic)
                if slide_audio_files:
                    logger.info(
                        "[render:%s] %d audio files generated",
                        job_id,
                        len(slide_audio_files),
                    )
                else:
                    logger.warning("[render:%s] TTS service unavailable — video will be silent", job_id)
            except Exception as exc:
                logger.warning("[render:%s] TTS failed: %s — continuing without audio", job_id, exc)
                slide_audio_files = []
                slide_durations = []

        # Provide a default duration if audio generation was skipped or failed
        if not slide_durations:
            slide_durations = [slide_hold] * len(slides)

        await job_store.update_job(job_id, progress=55, slide_audio_files=slide_audio_files)

        # ── Step 2.6: Create timed audio track for video muxing ───────────
        # Position each slide's audio at the right timestamp so it syncs
        # with the rendered animation when muxed into the final MP4.
        timed_audio_path: str | None = None
        if slide_audio_files and any(f for f in slide_audio_files):
            try:
                timed_audio_path, real_durations = await _create_timed_audio(
                    job_id=job_id,
                    slide_audio_files=slide_audio_files,
                    slide_durations=slide_durations,
                    output_dir=settings.output_dir,
                )
                # Use the real probed durations so the animation holds each
                # slide for exactly as long as its audio — single source of truth.
                if real_durations and len(real_durations) == len(slide_durations):
                    logger.info(
                        "[render:%s] Updating slide_durations with real probed values: %s → %s",
                        job_id,
                        [round(d, 3) for d in slide_durations],
                        [round(d, 3) for d in real_durations],
                    )
                    slide_durations = real_durations
            except Exception as exc:
                logger.warning(
                    "[render:%s] Timed audio creation failed: %s — video will be silent",
                    job_id, exc,
                )

        # ── Step 3: Write variables.json ──────────────────────────────────

        # slide_durations has N+1 entries: [topic_dur, slide0_dur, slide1_dur, ...]
        # textSlides has N entries: [slide0, slide1, ...]
        # Strip the topic duration (index 0) so indices match textSlides in the animation.
        content_durations = slide_durations[1:] if len(slide_durations) > len(slides) else slide_durations
        logger.info(
            "[render:%s] slide_durations (all=%d, content=%d): %s",
            job_id, len(slide_durations), len(content_durations),
            [round(d, 3) for d in content_durations],
        )

        # Motion Canvas variables must ALL be strings (Record<string, string>)
        variables = {
            "circleColor": request.circle_color,
            "bgColor": request.bg_color,
            "topic": request.topic,
            "backgroundImage": background_image,
            "backgroundImages": json.dumps(slide_backgrounds),
            "slideAudioFiles": json.dumps(slide_audio_files),
            "slideDurations": json.dumps(content_durations),
            "textSlides": json.dumps(slides),
            "bgAnim": str(bg_anim),
        }
        settings.variables_path.write_text(json.dumps(variables, indent=2) + "\n")
        logger.info("[render:%s] Variables written to %s", job_id, settings.variables_path)

        # ── Step 4: Call Node.js render service ───────────────────────────
        await job_store.update_job(
            job_id,
            status=JobStatus.RENDERING,
            progress=55,
            current_step="Rendering animation frames …",
        )
        logger.info("[render:%s] Calling Node.js render service at %s …", job_id, RENDER_SERVICE_URL)

        async with httpx.AsyncClient() as client:
            # Check render service is reachable
            try:
                health = await client.get(f"{RENDER_SERVICE_URL}/health", timeout=5.0)
                health_data = health.json()
                logger.info("[render:%s] Render service health: %s", job_id, health_data)

                # Wait if another render is in progress
                if health_data.get("rendering"):
                    logger.info("[render:%s] Render service busy, waiting …", job_id)
                    await job_store.update_job(job_id, current_step="Waiting for renderer …")
                    for _ in range(180):  # max 15 min wait
                        await asyncio.sleep(5)
                        status_resp = await client.get(f"{RENDER_SERVICE_URL}/status", timeout=5.0)
                        if not status_resp.json().get("rendering"):
                            break
                    else:
                        raise RuntimeError("Render service busy for too long (15 min)")
                    await job_store.update_job(job_id, current_step="Rendering animation frames …")

            except httpx.ConnectError:
                raise RuntimeError(
                    f"Node.js render service not reachable at {RENDER_SERVICE_URL}. "
                    "Start it with: node server.render.js"
                )

            # Call render — blocks until Puppeteer + FFmpeg finish
            try:
                render_resp = await client.post(
                    f"{RENDER_SERVICE_URL}/render",
                    json={},
                    timeout=httpx.Timeout(95 * 60, connect=10.0),
                )
            except httpx.ReadTimeout:
                raise RuntimeError("Render timed out after 95 minutes")

            if render_resp.status_code != 200:
                error_data = render_resp.json()
                raise RuntimeError(f"Render failed: {error_data.get('error', 'unknown')}")

            result = render_resp.json()
            logger.info(
                "[render:%s] Node.js render complete — %d frames in %ss",
                job_id,
                result.get("frameCount", 0),
                result.get("duration", "?"),
            )

        # ── Step 5: No longer needed, audio is part of the main render ──────
        await job_store.update_job(job_id, progress=95)

        mp4_path = settings.output_dir / "video.mp4"
        video_file = None
        if mp4_path.exists():
            video_file = f"/api/render/{job_id}/download"

        await job_store.update_job(
            job_id,
            status=JobStatus.COMPLETE,
            progress=100,
            current_step="Complete",
            video_url=video_file,
        )
        logger.info("[render:%s] Pipeline complete!", job_id)

    except Exception as exc:
        logger.exception("[render:%s] Pipeline failed: %s", job_id, exc)
        await job_store.update_job(
            job_id,
            status=JobStatus.FAILED,
            current_step="Failed",
            error=str(exc),
        )
