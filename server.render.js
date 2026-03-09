/**
 * server.render.js — Node.js Render Service (Port 4000)
 *
 * Single responsibility: render Motion Canvas animations.
 * Called by FastAPI (port 8000) after it writes variables.json.
 *
 * Endpoints:
 *   POST /render          — render current variables.json → PNGs → MP4
 *   GET  /health          — health check
 *   GET  /download/:file  — download rendered files
 *
 * FastAPI handles: Gemini, ComfyUI, variables.json, job orchestration
 * This service handles: Vite, Puppeteer, FFmpeg — that's it.
 */

const express = require('express');
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

const app = express();
app.use(express.json());

const PORT = process.env.RENDER_PORT || 4000;
const VITE_PORT = 9000;
const OUTPUT_DIR = path.join(__dirname, 'output');
const PUBLIC_DIR = path.join(__dirname, 'public');

// Frame format: project.meta uses image/jpeg at quality 80 to reduce
// frame size from ~4.5 MB (PNG) to ~200-400 KB (JPEG) — a 10-15x reduction.
// This is the single most important change for preventing ENOSPC on tight disks.
const FRAME_EXT = '.jpeg';  // matches project.meta fileType: "image/jpeg"
const FRAME_GLOB = '%06d.jpeg';  // for FFmpeg -i pattern

// ── Vite dev server ─────────────────────────────────────────────────────────

let viteProcess = null;
let vitePort = VITE_PORT;

/**
 * Kill the running Vite process so the next startVite() reads fresh files.
 * This is critical because Vite caches variables.json in memory via HMR.
 * Also kills any orphaned process on the Vite port (e.g. after ENOSPC crash).
 */
function stopVite() {
  return new Promise((resolve) => {
    let resolved = false;
    const finish = () => {
      if (resolved) return;      // prevent double-resolve
      resolved = true;
      if (forceKillTimer) clearTimeout(forceKillTimer);
      // Kill anything left on the Vite port (handles crash orphans)
      try {
        execSync(`fuser -k ${VITE_PORT}/tcp 2>/dev/null`, { stdio: 'ignore' });
      } catch { /* port was free */ }
      viteProcess = null;
      resolve();
    };

    if (!viteProcess) return finish();

    console.log('[vite] Stopping Vite to clear module cache...');
    const proc = viteProcess;          // capture reference to THIS process
    viteProcess.on('exit', finish);
    viteProcess.kill('SIGTERM');
    // Force kill after 5s if it hasn't exited
    var forceKillTimer = setTimeout(() => {
      if (proc === viteProcess && viteProcess) {  // only kill if it's still the SAME process
        viteProcess.kill('SIGKILL');
      }
      finish();
    }, 5000);
  });
}

function startVite() {
  return new Promise((resolve, reject) => {
    if (viteProcess) return resolve();

    console.log('[vite] Starting Vite dev server...');
    viteProcess = spawn('npx', ['vite', '--port', String(VITE_PORT)], {
      cwd: __dirname,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let started = false;
    const onData = (chunk) => {
      const text = chunk.toString();
      process.stdout.write(`[vite] ${text}`);
      const portMatch = text.match(/localhost:(\d+)/);
      if (portMatch) {
        vitePort = parseInt(portMatch[1], 10);
      }
      if (!started && text.includes('Local:')) {
        started = true;
        console.log(`[vite] Detected port: ${vitePort}`);
        resolve();
      }
    };

    viteProcess.stdout.on('data', onData);
    viteProcess.stderr.on('data', onData);

    viteProcess.on('error', (err) => {
      if (!started) reject(err);
    });

    viteProcess.on('exit', (code) => {
      console.log(`[vite] Exited with code ${code}`);
      viteProcess = null;
    });

    setTimeout(() => {
      if (!started) reject(new Error('Vite dev server failed to start within 30s'));
    }, 30000);
  });
}

// ── Puppeteer render ────────────────────────────────────────────────────────

async function renderWithPuppeteer() {
  const browser = await puppeteer.launch({
    headless: 'new',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu-compositing',
      '--disable-extensions',
      '--disable-background-networking',
      '--disable-sync',
      '--disable-translate',
      '--no-first-run',
      '--disable-infobars',
      '--disable-features=TranslateUI',
      '--mute-audio',
      '--single-process',
    ],
  });

  try {
    const page = await browser.newPage();
    const logs = [];
    page.on('console', (msg) => {
      const text = `[browser] ${msg.text()}`;
      logs.push(text);
      // Forward [SCENE] messages immediately to server console
      if (msg.text().includes('[SCENE]')) {
        console.log(text);
      }
    });

    console.log('[render] Opening Motion Canvas editor...');
    const cacheBust = `?t=${Date.now()}`;
    await page.goto(`http://localhost:${vitePort}/${cacheBust}`, {
      waitUntil: 'networkidle2',
      timeout: 120000,
    });

    // ── Inject Google Fonts Inter so text always renders ──
    await page.addStyleTag({
      url: 'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800;900&display=swap',
    }).catch(() => {
      console.log('[render] Google Fonts unavailable — relying on system Inter font');
    });

    // Wait for Inter font to be available (system or Google Fonts)
    await page.evaluate(async () => {
      try {
        await document.fonts.load('400 16px Inter');
        await document.fonts.load('800 16px Inter');
        await document.fonts.ready;
      } catch { /* best effort */ }
    }).catch(() => {});
    console.log('[render] Fonts loaded');

    await page.waitForFunction(() => document.querySelector('button') !== null, {
      timeout: 60000,
    });

    const browserLogs = logs.join('\n');
    if (browserLogs.length > 0) {
      console.log('[render] Browser console (pre-render):', browserLogs.substring(0, 1000));
    }

    await new Promise((r) => setTimeout(r, 800));

    // Clear old rendered frames (but preserve audio/ directory for timed audio)
    const oldPngDir = path.join(OUTPUT_DIR, 'project');
    if (fs.existsSync(oldPngDir)) {
      fs.rmSync(oldPngDir, { recursive: true, force: true });
    }
    // Also remove old video files
    const oldMp4 = path.join(OUTPUT_DIR, 'video.mp4');
    if (fs.existsSync(oldMp4)) fs.unlinkSync(oldMp4);
    const oldMuxed = path.join(OUTPUT_DIR, 'video_with_audio.mp4');
    if (fs.existsSync(oldMuxed)) fs.unlinkSync(oldMuxed);

    // Remove legacy partial files
    if (fs.existsSync(OUTPUT_DIR)) {
      try {
        const files = fs.readdirSync(OUTPUT_DIR);
        for (const f of files) {
           if (f.startsWith('_partial') || f === 'frames.txt') {
             try { fs.unlinkSync(path.join(OUTPUT_DIR, f)); } catch {}
           }
        }
      } catch {}
    }

    console.log('[render] Looking for the Render button...');
    const clicked = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll('button'));
      const renderBtn = buttons.find(
        (b) =>
          b.textContent.trim() === 'Render' ||
          b.textContent.includes('Render'),
      );
      if (renderBtn) {
        renderBtn.click();
        return true;
      }
      return false;
    });

    if (!clicked) {
      const clickedAlt = await page.evaluate(() => {
        const allEls = Array.from(document.querySelectorAll('*'));
        const renderEl = allEls.find(
          (el) => el.textContent.trim() === 'Render' && el.children.length === 0,
        );
        if (renderEl) {
          renderEl.click();
          return true;
        }
        return false;
      });
      if (!clickedAlt) {
        throw new Error(
          'Could not find the Render button. Logs: ' + logs.slice(-10).join('\n'),
        );
      }
    }

    console.log('[render] Render button clicked, waiting for output...');

    // Wait for render completion
    // Progressive disk management: when disk is tight, we start FFmpeg
    // mid-render to encode completed frames, then delete them to free space.
    const startTime = Date.now();
    const TIMEOUT = 3600000; // 60 minutes (increased for slow machines)
    let lastFileCount = 0;
    let lastHighestFrame = -1;
    let stableCount = 0;

    // Compute expected frame count directly from variables.json (reliable).
    // This avoids depending on browser console messages which fire at
    // unpredictable times during recalculation.
    let expectedFrames = 0;
    try {
      const varsPath = path.join(__dirname, 'src', 'variables.json');
      const vars = JSON.parse(fs.readFileSync(varsPath, 'utf-8'));
      const slideDurations = JSON.parse(vars.slideDurations || '[]');
      const textSlides = JSON.parse(vars.textSlides || '[]');
      const BGIMAGE_TIME = 1.0;
      const INTRO_TIME = 5.35;
      const SLIDE_BG_CROSSFADE = 0.6;
      const SLIDE_TRANSITION_FIRST = 1.25;
      const SLIDE_TRANSITION_REST = 1.85;
      const SLIDE_REVEAL = 0.6;
      const OUTRO_TIME = 5.6;
      const totalHold = slideDurations.reduce((a, b) => a + b, 0);
      const firstSlideOverhead = SLIDE_BG_CROSSFADE + SLIDE_TRANSITION_FIRST + SLIDE_REVEAL;
      const otherSlideOverhead = SLIDE_BG_CROSSFADE + SLIDE_TRANSITION_REST + SLIDE_REVEAL;
      const slideOverhead = textSlides.length > 0 ? firstSlideOverhead + Math.max(0, textSlides.length - 1) * otherSlideOverhead : 0;
      const totalDuration = BGIMAGE_TIME + INTRO_TIME + slideOverhead + totalHold + OUTRO_TIME;
      expectedFrames = Math.ceil(totalDuration * 30);
      console.log(`[render] Expected: ${totalDuration.toFixed(2)}s → ${expectedFrames} frames (${textSlides.length} slides, totalHold=${totalHold.toFixed(2)}s)`);
    } catch (e) {
      console.log(`[render] Could not compute expected frames from variables.json: ${e.message}`);
      // Fallback: try to parse from browser console logs
      const slideLog = logs.find(l => l.includes('[SCENE] slides='));
      if (slideLog) {
        const m = slideLog.match(/durations=\[([\d.,\s]+)\]/);
        const sMatch = slideLog.match(/slides=(\d+)/);
        if (m && sMatch) {
          const durs = m[1].split(',').map(Number);
          const nSlides = parseInt(sMatch[1], 10);
          const totalHold = durs.reduce((a, b) => a + b, 0);
          const firstOH = 0.6 + 1.25 + 0.6;
          const restOH = 0.6 + 1.85 + 0.6;
          const totalDuration = 1.0 + 5.35 + (nSlides > 0 ? firstOH + Math.max(0, nSlides - 1) * restOH : 0) + totalHold + 5.6;
          expectedFrames = Math.ceil(totalDuration * 30);
          console.log(`[render] Expected (from console): ${totalDuration.toFixed(2)}s → ${expectedFrames} frames`);
        }
      }
    }
    let encodedUpTo = -1;  // track which frames we've already encoded
    let partialVideos = [];  // partial MP4s from progressive encoding

    const pngDir = path.join(OUTPUT_DIR, 'project');

    /**
     * Proactively ENCODE then delete frames when disk space is low.
     * Encodes frames to a partial MP4 first so they are preserved,
     * then deletes the PNGs to free disk space.
     * Keeps the last KEEP_BUFFER frames untouched so Motion Canvas
     * doesn't hit write errors on frames it might still be flushing.
     */
    const KEEP_BUFFER = 30;
    // Trigger cleanup early — encoding 200 frames to MP4 needs ~50-100 MB
    // temp space, so we must start well before disk is critically low.
    // Dynamically set based on whether disk can hold all expected frames.
    let LOW_DISK_MB = 2000;  // default: start cleaning at 2 GB free
    try {
      const dfOut = execSync("df --output=avail / | tail -1", { encoding: 'utf-8' }).trim();
      const availMB = Math.round(parseInt(dfOut, 10) / 1024);
      const estTotalMB = expectedFrames > 0 ? Math.ceil(expectedFrames * 4.5) : 2500;
      if (availMB < estTotalMB) {
        // Disk can't hold all frames — be very aggressive
        LOW_DISK_MB = Math.min(availMB - 200, Math.round(estTotalMB * 0.7));
        LOW_DISK_MB = Math.max(LOW_DISK_MB, 1500);  // never below 1.5 GB
      }
      console.log(`[render] Disk: ${availMB} MB free, est. need ${estTotalMB} MB, cleanup at ${LOW_DISK_MB} MB`);
    } catch { /* proceed with default threshold */ }

    // Maximum frames to encode in a single batch — keeps FFmpeg fast
    // and limits temp disk usage during encoding.
    const MAX_BATCH = 200;

    async function progressiveCleanup(currentFrameCount) {
      // Only act when there are enough frames to be worth cleaning
      if (currentFrameCount < KEEP_BUFFER + 30) return;

      let availMB = Infinity;
      try {
        const dfOut = execSync("df --output=avail / | tail -1", { encoding: 'utf-8' }).trim();
        availMB = Math.round(parseInt(dfOut, 10) / 1024);
      } catch { return; }

      if (availMB > LOW_DISK_MB) return;

      console.log(`[render] Disk at ${availMB} MB (threshold ${LOW_DISK_MB} MB) — starting batch cleanup...`);

      // Loop: encode & delete in small batches until disk is safe or nothing left to clean
      let loops = 0;
      while (loops < 20) {  // safety cap
        loops++;
        const safeDeleteUpTo = currentFrameCount - KEEP_BUFFER;
        if (safeDeleteUpTo <= encodedUpTo + 1) break;  // nothing left to clean

        const deleteFrom = encodedUpTo + 1;
        // Limit this batch to MAX_BATCH frames
        const batchEnd = Math.min(deleteFrom + MAX_BATCH, safeDeleteUpTo);

        // ── Encode batch to a partial MP4 BEFORE deleting ──
        const partialIdx = partialVideos.length;
        const partialFile = path.join(OUTPUT_DIR, `_partial_${partialIdx}.mp4`);
        const partialConcatFile = path.join(OUTPUT_DIR, `_partial_concat_${partialIdx}.txt`);

        const lines = [];
        for (let i = deleteFrom; i < batchEnd; i++) {
          const framePath = path.join(pngDir, String(i).padStart(6, '0') + FRAME_EXT);
          if (fs.existsSync(framePath)) {
            lines.push(`file '${framePath}'\nduration 0.0333333`);
          }
        }

        if (lines.length === 0) break;

        fs.writeFileSync(partialConcatFile, lines.join('\n') + '\n');
        try {
          execSync(
            `ffmpeg -y -f concat -safe 0 -i "${partialConcatFile}" -c:v libx264 -pix_fmt yuv420p -preset ultrafast "${partialFile}" 2>&1`,
            { stdio: 'pipe', timeout: 120000 },
          );
          partialVideos.push(partialFile);
          console.log(`[render] Batch ${loops}: encoded frames ${String(deleteFrom).padStart(6,'0')}–${String(batchEnd - 1).padStart(6,'0')} → ${path.basename(partialFile)} (${lines.length} frames)`);
        } catch (encErr) {
          console.warn(`[render] Failed to encode partial MP4 — NOT deleting frames: ${(encErr.message || '').slice(-200)}`);
          try { fs.unlinkSync(partialConcatFile); } catch {}
          return;  // Don't delete frames if encoding failed
        }
        try { fs.unlinkSync(partialConcatFile); } catch {}

        // Now safe to delete the encoded PNGs from this batch
        let deleted = 0;
        for (let i = deleteFrom; i < batchEnd; i++) {
          const framePath = path.join(pngDir, String(i).padStart(6, '0') + FRAME_EXT);
          try {
            if (fs.existsSync(framePath)) {
              fs.unlinkSync(framePath);
              deleted++;
            }
          } catch { /* ignore */ }
        }
        encodedUpTo = batchEnd - 1;
        console.log(`[render] Batch ${loops}: freed ${deleted} PNGs (encodedUpTo=${encodedUpTo})`);

        // Recheck disk — stop if we're safe now
        try {
          const dfOut2 = execSync("df --output=avail / | tail -1", { encoding: 'utf-8' }).trim();
          availMB = Math.round(parseInt(dfOut2, 10) / 1024);
          console.log(`[render] After batch ${loops}: ${availMB} MB free`);
          if (availMB > LOW_DISK_MB) break;  // enough space recovered
        } catch { break; }
      }
    }

    while (Date.now() - startTime < TIMEOUT) {
      await new Promise((r) => setTimeout(r, 2000));  // check every 2s instead of 3s

      if (fs.existsSync(OUTPUT_DIR)) {
        const files = fs.readdirSync(OUTPUT_DIR, { recursive: true }).map(String);
        const pngFiles = files.filter((f) => f.endsWith(FRAME_EXT) || f.endsWith('.png'));
        const fileCount = pngFiles.length;

        // Find the highest frame number (not just count) — needed after cleanup deletes earlier frames
        let highestFrame = 0;
        for (const f of pngFiles) {
          const base = path.basename(f, path.extname(f));
          const num = parseInt(base, 10);
          if (!isNaN(num) && num > highestFrame) highestFrame = num;
        }

        if (fileCount > 0 && (fileCount !== lastFileCount || highestFrame > lastFileCount)) {
          const elapsed = ((Date.now() - startTime) / 1000).toFixed(0);
          console.log(`[render] Progress: ${fileCount} PNGs on disk, highest frame #${highestFrame} (${elapsed}s elapsed)...`);
          // Use highestFrame+1 as the "total frames rendered so far"
          try {
            await progressiveCleanup(highestFrame + 1);
          } catch (cleanupErr) {
            console.warn(`[render] Progressive cleanup error (non-fatal): ${cleanupErr.message}`);
          }
        }

        // Check for direct video output (only match video.mp4 — the final output)
        const videoFile = files.find(
          (f) => path.basename(f) === 'video.mp4',
        );
        if (videoFile) {
          const filePath = path.join(OUTPUT_DIR, videoFile);
          const sizeBefore = fs.statSync(filePath).size;
          await new Promise((r) => setTimeout(r, 3000));
          const sizeAfter = fs.statSync(filePath).size;
          if (sizeAfter > 0 && sizeAfter === sizeBefore) {
            console.log(`[render] Complete: ${videoFile} (${sizeAfter} bytes)`);
            return { files, videoFile, frameCount: fileCount };
          }
        }

        // Image sequence — smart completion detection:
        // 1. If we know expected frame count and reached it: short stable check
        // 2. If we know expected count but haven't reached it: very patient (6 min)
        // 3. Unknown expected count: very patient (6 min)
        // NOTE: We do NOT use "[SCENE] Animation complete" for detection because
        // it fires during Motion Canvas recalculation (before frame export starts),
        // which caused false early termination.
        // Use highestFrame+1 (total rendered) for expected comparison since cleanup deletes PNGs
        const totalRendered = highestFrame + 1;
        if (totalRendered > 0 && highestFrame === lastHighestFrame) {
          stableCount++;

          // Determine the appropriate threshold
          let threshold;
          if (expectedFrames > 0 && totalRendered >= expectedFrames) {
            threshold = 3; // 6 seconds — exact match, done quickly
          } else if (expectedFrames > 0 && totalRendered >= expectedFrames - 5) {
            threshold = 5; // 10 seconds — very close to expected
          } else if (expectedFrames > 0 && totalRendered >= expectedFrames * 0.9) {
            threshold = 60; // 2 minutes
          } else {
            threshold = 300; // 10 minutes
          }

          if (stableCount >= threshold) {
            console.log(`[render] Complete: ${totalRendered} total frames rendered (stable for ${stableCount * 2}s, expected=${expectedFrames})`);
            const sceneLogs = logs.filter(l => l.includes('[SCENE]'));
            console.log(`[render] Scene logs (${sceneLogs.length} entries):`);
            sceneLogs.forEach(l => console.log('  ', l));
            if (expectedFrames > 0 && totalRendered < expectedFrames * 0.8) {
              console.warn(`[render] WARNING: Only ${totalRendered}/${expectedFrames} frames rendered — possible premature cutoff`);
            }
            return { files, videoFile: null, frameCount: fileCount, totalFrames: totalRendered, encodedUpTo, partialVideos };
          }
        } else {
          stableCount = 0;
          lastHighestFrame = highestFrame;
          lastFileCount = fileCount;
        }
      }
    }

    throw new Error('Render timed out after 30 minutes');
  } finally {
    await browser.close();
  }
}

// ── FFmpeg encode ───────────────────────────────────────────────────────────

function convertToMp4(totalFrames, encodedUpTo, partialVideos = []) {
  const pngDir = path.join(OUTPUT_DIR, 'project');
  const mp4Path = path.join(OUTPUT_DIR, 'video.mp4');

  if (!fs.existsSync(pngDir)) {
    // If we have partial videos but no remaining PNGs, concat the partials
    if (partialVideos.length > 0) {
      console.log(`[ffmpeg] No PNG dir but ${partialVideos.length} partial MP4s exist — concatenating`);
    } else {
      throw new Error('No PNG output directory found');
    }
  }

  // Count remaining PNGs
  const pngs = fs.existsSync(pngDir)
    ? fs.readdirSync(pngDir).filter(f => f.endsWith(FRAME_EXT) || f.endsWith('.png')).sort()
    : [];

  const hasPartials = partialVideos.length > 0;
  const hasGaps = encodedUpTo >= 0;

  if (pngs.length === 0 && !hasPartials) {
    throw new Error('No PNG frames found in output/project/');
  }

  console.log(`[ffmpeg] Found ${pngs.length} PNG frames${pngs.length > 0 ? ` (${pngs[0]} → ${pngs[pngs.length - 1]})` : ''}${hasPartials ? `, ${partialVideos.length} partial MP4(s)` : ''}${hasGaps ? ` (frames 0-${encodedUpTo} were encoded progressively)` : ''}`);

  try {
    execSync('which ffmpeg', { stdio: 'ignore' });
  } catch {
    throw new Error('ffmpeg not installed — cannot encode video');
  }

  console.log('[ffmpeg] Converting to MP4...');
  try {
    if (hasPartials) {
      // ── Progressive encode path: concat partial MP4s + remaining PNGs ──
      // Step 1: encode remaining PNGs to a final partial
      const allParts = [...partialVideos];
      if (pngs.length > 0) {
        const remainingMp4 = path.join(OUTPUT_DIR, '_partial_remaining.mp4');
        const remConcatFile = path.join(OUTPUT_DIR, '_remaining_frames.txt');
        const remLines = pngs.map(f => `file '${path.join(pngDir, f)}'`);
        const remEntries = remLines.map(l => `${l}\nduration 0.0333333`).join('\n');
        fs.writeFileSync(remConcatFile, remEntries + '\n');
        execSync(
          `ffmpeg -y -f concat -safe 0 -i "${remConcatFile}" -c:v libx264 -pix_fmt yuv420p -preset fast "${remainingMp4}" 2>&1`,
          { stdio: 'pipe', timeout: 300000 },
        );
        try { fs.unlinkSync(remConcatFile); } catch {}
        allParts.push(remainingMp4);
        console.log(`[ffmpeg] Encoded ${pngs.length} remaining PNGs to partial`);

        // Delete remaining PNGs immediately to free space for final concat
        for (const f of pngs) {
          try { fs.unlinkSync(path.join(pngDir, f)); } catch {}
        }
        console.log(`[ffmpeg] Freed ${pngs.length} remaining PNGs before final concat`);
      }

      // Step 2: concat all partials into final video
      const finalConcatFile = path.join(OUTPUT_DIR, '_final_concat.txt');
      fs.writeFileSync(
        finalConcatFile,
        allParts.map(f => `file '${f}'`).join('\n') + '\n',
      );
      execSync(
        `ffmpeg -y -f concat -safe 0 -i "${finalConcatFile}" -c copy -movflags +faststart "${mp4Path}" 2>&1`,
        { stdio: 'pipe', timeout: 300000 },
      );
      console.log(`[ffmpeg] Concatenated ${allParts.length} parts into final MP4`);

      // Clean up partial files
      try { fs.unlinkSync(finalConcatFile); } catch {}
      for (const pf of allParts) {
        try { fs.unlinkSync(pf); } catch {}
      }
    } else if (hasGaps) {
      // Frames have gaps but no partials — use concat demuxer
      const concatFile = path.join(OUTPUT_DIR, 'frames.txt');
      const lines = pngs.map(f => `file '${path.join(pngDir, f)}'`);
      const entries = lines.map(l => `${l}\nduration 0.0333333`).join('\n');
      fs.writeFileSync(concatFile, entries + '\n');
      execSync(
        `ffmpeg -y -f concat -safe 0 -i "${concatFile}" -c:v libx264 -pix_fmt yuv420p -preset fast -movflags +faststart "${mp4Path}" 2>&1`,
        { stdio: 'pipe', timeout: 300000 },
      );
      fs.unlinkSync(concatFile);
    } else {
      // Sequential frames — use standard pattern
      execSync(
        `ffmpeg -y -framerate 30 -i "${pngDir}/${FRAME_GLOB}" -c:v libx264 -pix_fmt yuv420p -preset fast -movflags +faststart "${mp4Path}" 2>&1`,
        { stdio: 'pipe', timeout: 300000 },
      );
    }
  } catch (err) {
    const stderr = err.stderr ? err.stderr.toString().slice(-500) : err.message;
    console.error('[ffmpeg] FFmpeg failed:', stderr);
    throw new Error(`FFmpeg encoding failed: ${stderr.slice(-200)}`);
  }

  // Verify the MP4 was actually created and has reasonable size
  if (!fs.existsSync(mp4Path)) {
    throw new Error('FFmpeg ran but no video.mp4 was created');
  }
  const stat = fs.statSync(mp4Path);
  if (stat.size < 1000) {
    throw new Error(`FFmpeg output too small (${stat.size} bytes) — likely corrupted`);
  }

  console.log(`[ffmpeg] MP4 created: ${mp4Path} (${(stat.size / 1024).toFixed(0)} KB)`);

  // ── Mux audio if timed_master.wav exists ──────────────────────────────
  const timedAudioPath = path.join(OUTPUT_DIR, 'audio', 'timed_master.wav');
  if (fs.existsSync(timedAudioPath)) {
    console.log('[ffmpeg] Found timed audio — muxing into video...');

    // Log sync manifest if available
    const manifestPath = path.join(OUTPUT_DIR, 'audio', 'sync_manifest.json');
    if (fs.existsSync(manifestPath)) {
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
        console.log(`[sync] Manifest: ${manifest.slides.length} slides, ${manifest.sampleRate} Hz, ${manifest.totalVideoMs} ms total`);
        for (const s of manifest.slides) {
          console.log(`[sync]   ${s.id}: audio@${s.audioStartMs}ms text@${s.textStartMs}ms dur=${s.audioDurationMs}ms`);
        }
      } catch { /* non-critical */ }
    }

    const mp4WithAudio = path.join(OUTPUT_DIR, 'video_with_audio.mp4');
    try {
      // -ar 48000: match the 48 kHz timed_master.wav (integer samples/frame at 30fps)
      // -avoid_negative_ts make_zero: prevent AAC priming delay from shifting audio
      // -async 1: correct any remaining sub-sample timestamp drift
      execSync(
        `ffmpeg -y -i "${mp4Path}" -i "${timedAudioPath}" ` +
        `-c:v copy -c:a aac -b:a 192k -ar 48000 ` +
        `-avoid_negative_ts make_zero -shortest ` +
        `-movflags +faststart "${mp4WithAudio}" 2>&1`,
        { stdio: 'pipe', timeout: 120000 },
      );
      // Replace original with audio version
      if (fs.existsSync(mp4WithAudio)) {
        const audioStat = fs.statSync(mp4WithAudio);
        if (audioStat.size > 1000) {
          fs.renameSync(mp4WithAudio, mp4Path);
          console.log(`[ffmpeg] Audio muxed successfully — final video: ${(fs.statSync(mp4Path).size / 1024).toFixed(0)} KB`);
        } else {
          console.warn('[ffmpeg] Audio mux output too small — keeping video without audio');
          fs.unlinkSync(mp4WithAudio);
        }
      }
    } catch (muxErr) {
      const stderr = muxErr.stderr ? muxErr.stderr.toString().slice(-300) : muxErr.message;
      console.warn('[ffmpeg] Audio muxing failed (video preserved without audio):', stderr);
      // Clean up failed mux output
      if (fs.existsSync(mp4WithAudio)) fs.unlinkSync(mp4WithAudio);
    }
  } else {
    console.log('[ffmpeg] No timed audio found — video will be silent');
  }

  // Clean up PNG frames to free disk space
  if (fs.existsSync(pngDir)) {
    console.log('[ffmpeg] Cleaning up PNG frames to free disk space...');
    fs.rmSync(pngDir, { recursive: true, force: true });
  }

  return 'video.mp4';
}

// ── API Routes ──────────────────────────────────────────────────────────────

// Track render state to prevent concurrent renders
let isRendering = false;

/**
 * POST /render
 *
 * Expects variables.json to already be written by FastAPI.
 * Renders the animation and encodes to MP4.
 *
 * Returns: { success, frameCount, videoFile, duration }
 */
app.post('/render', async (req, res) => {
  if (isRendering) {
    return res.status(409).json({
      success: false,
      error: 'A render is already in progress',
    });
  }

  isRendering = true;
  const startTime = Date.now();

  try {
    // ── Check disk space before rendering ──
    try {
      const dfOut = execSync("df --output=avail / | tail -1", { encoding: 'utf-8' }).trim();
      const availKB = parseInt(dfOut, 10);
      const availMB = Math.round(availKB / 1024);
      console.log(`[render] Available disk space: ${availMB} MB`);
      if (availMB < 200) {
        throw new Error(`Not enough disk space (${availMB} MB free, need at least 200 MB). Clean up files and try again.`);
      }
      if (availMB < 1000) {
        console.warn(`[render] WARNING: Low disk space (${availMB} MB). Progressive cleanup will encode-and-delete frames during render to save space.`);
      }
    } catch (spaceErr) {
      if (spaceErr.message.includes('Not enough disk space')) throw spaceErr;
      console.warn('[render] Could not check disk space:', spaceErr.message);
    }

    // ── Clean old output to maximize available space ──
    const oldPngDirPre = path.join(OUTPUT_DIR, 'project');
    if (fs.existsSync(oldPngDirPre)) {
      const oldPngs = fs.readdirSync(oldPngDirPre).filter(f => f.endsWith(FRAME_EXT) || f.endsWith('.png'));
      if (oldPngs.length > 0) {
        console.log(`[render] Cleaning ${oldPngs.length} old PNG frames to free space...`);
        fs.rmSync(oldPngDirPre, { recursive: true, force: true });
      }
    }
    // Remove old partial files from interrupted renders
    if (fs.existsSync(OUTPUT_DIR)) {
      try {
        const oldFiles = fs.readdirSync(OUTPUT_DIR);
        for (const f of oldFiles) {
          if (f.startsWith('_partial') || f === 'frames.txt') {
            try { fs.unlinkSync(path.join(OUTPUT_DIR, f)); } catch {}
          }
        }
      } catch {}
    }

    // ── Restart Vite to clear cached variables.json from memory ──
    // Vite caches JSON imports via HMR; a full restart is the only
    // reliable way to ensure the scene reads the freshly-written data.
    await stopVite();

    // Touch variables.json to ensure fresh mtime
    const varsPath = path.join(__dirname, 'src', 'variables.json');
    if (fs.existsSync(varsPath)) {
      const now = new Date();
      fs.utimesSync(varsPath, now, now);
      console.log('[render] Touched variables.json — mtime updated');
    }

    await startVite();
    console.log('[render] Fresh Vite server ready — variables will be read from disk');
    await new Promise((r) => setTimeout(r, 1500));

    // Render via Puppeteer
    const result = await renderWithPuppeteer();

    // Encode to MP4 — always run convertToMp4 if video.mp4 doesn't exist yet
    const finalMp4 = path.join(OUTPUT_DIR, 'video.mp4');
    let mp4File = result.videoFile || null;
    if (!fs.existsSync(finalMp4)) {
      console.log('[render] No video.mp4 found — running FFmpeg encode...');
      mp4File = convertToMp4(result.totalFrames || result.frameCount, result.encodedUpTo, result.partialVideos || []);
    }

    // Final verification
    if (!fs.existsSync(finalMp4)) {
      throw new Error('Render completed but no video.mp4 was produced');
    }

    const duration = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`[render] Complete in ${duration}s — ${result.frameCount} frames`);

    res.json({
      success: true,
      frameCount: result.frameCount,
      videoFile: result.videoFile || mp4File,
      duration: parseFloat(duration),
    });
  } catch (err) {
    console.error('[render] Failed:', err.message);
    res.status(500).json({
      success: false,
      error: err.message,
    });
  } finally {
    isRendering = false;
  }
});

/**
 * GET /status — check if currently rendering
 */
app.get('/status', (_req, res) => {
  res.json({ rendering: isRendering });
});

/**
 * GET /download/:filename — download a rendered file
 */
app.get('/download/:filename', (req, res) => {
  const filePath = path.join(OUTPUT_DIR, req.params.filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found' });
  }
  res.download(filePath);
});

/**
 * GET /health
 */
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'motion-canvas-renderer',
    vite: viteProcess ? 'running' : 'stopped',
    rendering: isRendering,
  });
});

// Serve static files from public/ (background images)
app.use('/public', express.static(PUBLIC_DIR));

// ── Start ───────────────────────────────────────────────────────────────────

async function start() {
  // Kill old process on port
  try {
    execSync(`fuser -k ${PORT}/tcp 2>/dev/null`, { stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 500));
  } catch { /* port was free */ }

  app.listen(PORT, async () => {
    console.log('');
    console.log('  ◈ Motion Canvas Render Service');
    console.log('  ──────────────────────────────');
    console.log(`  Render API:  POST http://localhost:${PORT}/render`);
    console.log(`  Health:      http://localhost:${PORT}/health`);
    console.log(`  Download:    http://localhost:${PORT}/download/video.mp4`);
    console.log('');

    // Pre-warm Vite so first render is fast
    try {
      await startVite();
      console.log('[vite] Dev server is warm and ready');
    } catch (err) {
      console.warn('[vite] Failed to pre-start:', err.message);
    }
  });
}

start();

process.on('SIGINT', () => {
  if (viteProcess) viteProcess.kill();
  process.exit();
});
process.on('SIGTERM', () => {
  if (viteProcess) viteProcess.kill();
  process.exit();
});
