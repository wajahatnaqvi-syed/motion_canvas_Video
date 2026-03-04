"use client";

import { useEffect, useState, useRef } from "react";
import { getRenderStatus, getDownloadUrl } from "@/lib/api";
import type { RenderStatus } from "@/lib/types";
import { PIPELINE_STEPS } from "@/lib/types";

interface Props {
  jobId: string;
}

// Fun facts shown while waiting
const FUN_FACTS = [
  { icon: "🖼️", text: "Each frame is individually rendered as a high-quality PNG at 1920×1080." },
  { icon: "🤖", text: "Gemini AI analyzes your topic and creates educational content in seconds." },
  { icon: "🌐", text: "Motion Canvas uses the same rendering engine as modern web browsers." },
  { icon: "🎬", text: "Your video is rendered at 30fps — that's 1,800 frames per minute!" },
  { icon: "✨", text: "The golden accent color (#D4AF37) is inspired by the color of real gold." },
  { icon: "📺", text: "FFmpeg encoding your video is the same tool used by YouTube and Netflix." },
  { icon: "🎯", text: "AI presentations can explain complex topics in just 10 seconds." },
  { icon: "📐", text: "Every slide transition uses cubic bezier curves for that premium feel." },
  { icon: "🎥", text: "The Ken Burns-style zoom on each slide adds a cinematic look." },
  { icon: "⚡", text: "Your entire pipeline — from AI text to final MP4 — is fully automated." },
  { icon: "🖥️", text: "Puppeteer opens a headless Chrome browser to capture each animation frame." },
  { icon: "🎨", text: "ComfyUI uses the Flux 2 model to generate photorealistic backgrounds." },
  { icon: "📊", text: "Each video contains exactly 10 slides with progress indicators." },
  { icon: "🔄", text: "The intro features dual spinning rings with mathematical easing curves." },
  { icon: "💾", text: "The final video uses H.264 codec with faststart for instant browser playback." },
];

const QUOTES = [
  { text: "Creativity is intelligence having fun.", author: "Albert Einstein" },
  { text: "The best way to predict the future is to create it.", author: "Peter Drucker" },
  { text: "Design is not just what it looks like. Design is how it works.", author: "Steve Jobs" },
  { text: "Simplicity is the ultimate sophistication.", author: "Leonardo da Vinci" },
  { text: "Technology is best when it brings people together.", author: "Matt Mullenweg" },
  { text: "The only way to do great work is to love what you do.", author: "Steve Jobs" },
  { text: "Innovation distinguishes between a leader and a follower.", author: "Steve Jobs" },
  { text: "Any sufficiently advanced technology is indistinguishable from magic.", author: "Arthur C. Clarke" },
];

function getEstimatedTime(status: string, progress: number): string {
  if (status === "queued") return "~3 min";
  if (status === "generating_content") return "~3 min";
  if (status === "generating_image") return "~5-8 min";
  if (status === "rendering") {
    if (progress < 30) return "~2 min";
    if (progress < 50) return "~1.5 min";
    if (progress < 70) return "~1 min";
    if (progress < 90) return "~30 sec";
    return "Almost done!";
  }
  if (status === "encoding") return "~10 sec";
  if (status === "complete") return "Done!";
  return "";
}

function getStepDescription(status: string): string {
  switch (status) {
    case "queued": return "Your job is in the queue. The pipeline will start momentarily.";
    case "generating_content": return "Gemini AI is analyzing your topic and writing 10 educational slides.";
    case "generating_image": return "ComfyUI is generating unique background images for each slide with Flux 2.";
    case "rendering": return "Motion Canvas is rendering animated frames via headless Chrome.";
    case "encoding": return "FFmpeg is encoding your PNG frames into a polished MP4 video.";
    case "complete": return "Your video is ready to download and share!";
    case "failed": return "Something went wrong during the pipeline. Check the error below.";
    default: return "";
  }
}

export default function RenderProgress({ jobId }: Props) {
  const [status, setStatus] = useState<RenderStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [factIndex, setFactIndex] = useState(0);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [factFade, setFactFade] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const startTimeRef = useRef(Date.now());

  // Rotate fun facts every 5 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      setFactFade(false);
      setTimeout(() => {
        setFactIndex((i) => (i + 1) % FUN_FACTS.length);
        setQuoteIndex((i) => (i + 1) % QUOTES.length);
        setFactFade(true);
      }, 300);
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  // Elapsed time counter
  useEffect(() => {
    const timer = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startTimeRef.current) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Poll status
  useEffect(() => {
    let isMounted = true;
    let failCount = 0;
    const MAX_RETRIES = 5; // tolerate up to 5 consecutive poll failures (10s)

    const poll = async () => {
      try {
        const data = await getRenderStatus(jobId);
        if (!isMounted) return;
        failCount = 0; // reset on success
        setStatus(data);

        if (data.status === "complete" || data.status === "failed") {
          if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
          }
        }
      } catch (err) {
        if (!isMounted) return;
        failCount++;
        console.warn(`[poll] Fetch failed (${failCount}/${MAX_RETRIES}):`, err);
        if (failCount >= MAX_RETRIES) {
          setError(err instanceof Error ? err.message : "Failed to fetch status");
        }
        // else: silently retry on next interval
      }
    };

    poll();
    intervalRef.current = setInterval(poll, 2000);

    return () => {
      isMounted = false;
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [jobId]);

  const formatElapsed = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m}:${sec.toString().padStart(2, "0")}`;
  };

  if (error) {
    return (
      <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-6 text-center space-y-2">
        <div className="text-2xl">⚠️</div>
        <p className="text-sm text-red-400">{error}</p>
        <a href="/" className="inline-block text-xs text-gray-500 hover:text-gold transition-colors mt-2">
          Try again &rarr;
        </a>
      </div>
    );
  }

  if (!status) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-4">
        <div className="relative h-16 w-16">
          <div className="absolute inset-0 rounded-full border-2 border-dark-border border-t-gold animate-spin" style={{ animationDuration: "1.5s" }} />
          <div className="absolute inset-2 rounded-full border border-dark-border border-b-gold/30 animate-spin" style={{ animationDuration: "2.5s", animationDirection: "reverse" }} />
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="h-4 w-4 rounded-full bg-gold/10 animate-pulse" />
          </div>
        </div>
        <p className="text-xs t-text-faint tracking-wide">Connecting to pipeline...</p>
      </div>
    );
  }

  const currentStepIndex = PIPELINE_STEPS.findIndex(
    (s) => s.key === status.status
  );
  const isFailed = status.status === "failed";
  const isComplete = status.status === "complete";
  const isWorking = !isFailed && !isComplete;

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold t-text-heading">{status.topic}</h2>
          <p className="text-[11px] t-text-faint leading-relaxed max-w-md">
            {getStepDescription(status.status)}
          </p>
        </div>
        {isWorking && (
          <div className="flex items-center gap-2 rounded-full t-bg-surface border t-border px-3 py-1.5">
            <div className="h-1.5 w-1.5 rounded-full bg-gold animate-pulse" />
            <span className="text-[10px] font-mono t-text-muted">{formatElapsed(elapsed)}</span>
          </div>
        )}
      </div>

      {/* Main progress visualization */}
      {isWorking && (
        <div className="flex justify-center py-4">
          <div className="relative h-32 w-32">
            {/* Background track */}
            <svg className="absolute inset-0 h-32 w-32 -rotate-90" viewBox="0 0 120 120">
              <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(26,28,37,0.8)" strokeWidth="6" />
              <circle
                cx="60" cy="60" r="52" fill="none"
                stroke="url(#goldGradient)" strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={`${2 * Math.PI * 52}`}
                strokeDashoffset={`${2 * Math.PI * 52 * (1 - status.progress / 100)}`}
                className="transition-all duration-700 ease-out"
              />
              <defs>
                <linearGradient id="goldGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#B8941E" />
                  <stop offset="50%" stopColor="#D4AF37" />
                  <stop offset="100%" stopColor="#E8C94A" />
                </linearGradient>
              </defs>
            </svg>
            {/* Outer glow */}
            <div
              className="absolute -inset-4 rounded-full opacity-15 blur-2xl"
              style={{ background: "radial-gradient(circle, #D4AF37 0%, transparent 70%)" }}
            />
            {/* Center content */}
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-3xl font-bold t-text-heading font-mono">{status.progress}</span>
              <span className="text-[10px] text-gold/70 font-medium -mt-0.5">PERCENT</span>
            </div>
          </div>
        </div>
      )}

      {/* Progress bar (linear) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium t-text-muted">{status.current_step}</span>
          <span className="text-xs t-text-faint">
            {isWorking ? `Est. ${getEstimatedTime(status.status, status.progress)}` : ""}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-dark-border/50">
          <div
            className={`h-full rounded-full transition-all duration-700 ease-out ${
              isFailed
                ? "bg-red-500"
                : isComplete
                  ? "bg-green-500"
                  : "bg-gradient-to-r from-gold-dark via-gold to-gold-light"
            }`}
            style={{ width: `${status.progress}%` }}
          />
        </div>
      </div>

      {/* Pipeline steps — horizontal timeline */}
      <div className="relative">
        {/* Connecting line */}
        <div className="absolute top-5 left-6 right-6 h-px t-border" />
        <div
          className="absolute top-5 left-6 h-px bg-gradient-to-r from-gold to-gold-light transition-all duration-700"
          style={{
            width: `${Math.max(0, Math.min(100, (currentStepIndex / (PIPELINE_STEPS.length - 1)) * 100))}%`,
            maxWidth: "calc(100% - 48px)",
          }}
        />

        <div className="relative grid grid-cols-6 gap-1">
          {PIPELINE_STEPS.map((step, i) => {
            const isActive = step.key === status.status;
            const isDone = i < currentStepIndex || isComplete;
            return (
              <div key={step.key} className="flex flex-col items-center gap-2">
                {/* Node */}
                <div
                  className={`relative z-10 flex h-10 w-10 items-center justify-center rounded-full border-2 transition-all duration-500 ${
                    isActive
                      ? "border-gold bg-gold/10 shadow-lg shadow-gold/10"
                      : isDone
                        ? "border-green-500/50 bg-green-500/10"
                        : "t-border t-bg-surface"
                  }`}
                >
                  {/* Ping animation for active */}
                  {isActive && (
                    <div className="absolute inset-0 rounded-full border-2 border-gold animate-ping opacity-20" />
                  )}
                  <span className="text-sm">
                    {isDone && !isActive ? "✓" : step.icon}
                  </span>
                </div>
                {/* Label */}
                <span
                  className={`text-[9px] text-center leading-tight font-medium transition-colors ${
                    isActive ? "text-gold" : isDone ? "text-green-400/70" : "t-text-dim"
                  }`}
                >
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Fun facts + quotes (while working) */}
      {isWorking && (
        <div className="space-y-3 pt-2">
          {/* Fun fact card */}
          <div className="rounded-xl border t-border t-bg-surface p-4">
            <div
              className={`flex items-start gap-3 transition-opacity duration-300 ${
                factFade ? "opacity-100" : "opacity-0"
              }`}
            >
              <span className="text-lg mt-0.5 shrink-0">{FUN_FACTS[factIndex].icon}</span>
              <div className="space-y-1">
                <p className="text-[10px] uppercase tracking-widest text-gold/40 font-semibold">
                  Did you know?
                </p>
                <p className="text-[12px] t-text-muted leading-relaxed">
                  {FUN_FACTS[factIndex].text}
                </p>
              </div>
            </div>
          </div>

          {/* Quote */}
          <div
            className={`text-center py-2 transition-opacity duration-300 ${
              factFade ? "opacity-100" : "opacity-0"
            }`}
          >
            <p className="text-[11px] italic t-text-faint">
              &ldquo;{QUOTES[quoteIndex].text}&rdquo;
            </p>
            <p className="text-[10px] t-text-dim mt-1">
              &mdash; {QUOTES[quoteIndex].author}
            </p>
          </div>

          {/* Animated dots to show activity */}
          <div className="flex justify-center gap-1 pt-1">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-1 w-1 rounded-full bg-gold/30"
                style={{
                  animation: `pulse 1.5s ease-in-out infinite`,
                  animationDelay: `${i * 0.3}s`,
                }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Error */}
      {isFailed && status.error && (
        <div className="rounded-xl border border-red-500/20 bg-red-500/5 px-5 py-4 space-y-2">
          <div className="flex items-center gap-2">
            <svg className="h-4 w-4 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="text-sm font-medium text-red-400">Pipeline Error</span>
          </div>
          <p className="text-xs text-red-400/70 leading-relaxed">{status.error}</p>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-gray-500 hover:text-gold transition-colors mt-2"
          >
            Try again &rarr;
          </a>
        </div>
      )}

      {/* Success + Download */}
      {isComplete && status.video_url && (
        <div className="space-y-6 animate-slide-up text-center">
          {/* Success message */}
          <div className="space-y-2 pt-2">
            <div className="inline-flex items-center justify-center h-14 w-14 rounded-2xl bg-green-500/10 border border-green-500/20 mx-auto">
              <svg className="h-7 w-7 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h3 className="text-lg font-bold t-text-heading">Video Ready!</h3>
            <p className="text-xs t-text-muted">
              Rendered in {formatElapsed(elapsed)} &middot; {status.slides_count} slides &middot; 1080p
            </p>
          </div>

          {/* Download button */}
          <a
            href={getDownloadUrl(jobId)}
            download
            className="inline-flex items-center gap-3 rounded-2xl bg-gradient-to-r from-gold-dark via-gold to-gold-light px-10 py-4 text-base font-bold text-dark hover:shadow-xl hover:shadow-gold/20 transition-all duration-300 hover:scale-[1.02] active:scale-[0.98]"
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            Download MP4
          </a>

          {/* Secondary action */}
          <div>
            <a
              href="/"
              className="text-xs t-text-faint hover:text-gold transition-colors duration-200"
            >
              Create another video &rarr;
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
