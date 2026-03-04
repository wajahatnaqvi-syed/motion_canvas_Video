"use client";

import { useRef, useEffect, useState } from "react";

interface Props {
  videoUrl?: string | null;
  topic?: string;
  slideAudioFiles?: string[];
}

/**
 * VideoPreview — cinematic placeholder when no video is ready,
 * and a polished HTML5 video player once the MP4 is available.
 */
export default function VideoPreview({ videoUrl, topic, slideAudioFiles }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  // ── Placeholder canvas animation ────────────────────────────────────────
  useEffect(() => {
    if (videoUrl) return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = 640;
    const H = 360;
    canvas.width = W;
    canvas.height = H;

    let frame = 0;
    let animId: number;

    // Sparse, elegant gold particles
    const particles: { x: number; y: number; r: number; speed: number; opacity: number; phase: number }[] = [];
    for (let i = 0; i < 20; i++) {
      particles.push({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 1 + Math.random() * 2.5,
        speed: 0.15 + Math.random() * 0.35,
        opacity: 0.1 + Math.random() * 0.3,
        phase: Math.random() * Math.PI * 2,
      });
    }

    const draw = () => {
      frame++;

      // Dark background with subtle radial gradient
      const grad = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.6);
      grad.addColorStop(0, "#0d0e14");
      grad.addColorStop(1, "#08090d");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Particles (float upward)
      for (const p of particles) {
        p.y -= p.speed;
        if (p.y < -10) {
          p.y = H + 10;
          p.x = Math.random() * W;
        }
        const alpha = p.opacity * (0.5 + 0.5 * Math.sin(frame * 0.015 + p.phase));
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(212, 175, 55, ${alpha})`;
        ctx.fill();
      }

      // Subtle center glow
      const centerGlow = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, 120);
      centerGlow.addColorStop(0, "rgba(212, 175, 55, 0.03)");
      centerGlow.addColorStop(1, "transparent");
      ctx.fillStyle = centerGlow;
      ctx.fillRect(0, 0, W, H);

      // Play icon (triangle in circle)
      const cx = W / 2;
      const cy = H / 2 - 10;
      const pulse = 1 + 0.03 * Math.sin(frame * 0.04);

      // Circle
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(pulse, pulse);
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(212, 175, 55, 0.3)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Triangle
      ctx.beginPath();
      ctx.moveTo(-8, -12);
      ctx.lineTo(-8, 12);
      ctx.lineTo(14, 0);
      ctx.closePath();
      ctx.fillStyle = "rgba(212, 175, 55, 0.5)";
      ctx.fill();
      ctx.restore();

      // Subtitle text
      ctx.save();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "500 12px system-ui, -apple-system, sans-serif";
      ctx.fillStyle = "rgba(255, 255, 255, 0.2)";
      ctx.fillText("Video preview will appear here", W / 2, H / 2 + 35);
      ctx.restore();

      // Corner brackets (cinematic viewfinder)
      const bLen = 24;
      const bPad = 16;
      ctx.strokeStyle = "rgba(212, 175, 55, 0.15)";
      ctx.lineWidth = 1;

      // Top-left
      ctx.beginPath();
      ctx.moveTo(bPad + bLen, bPad);
      ctx.lineTo(bPad, bPad);
      ctx.lineTo(bPad, bPad + bLen);
      ctx.stroke();

      // Top-right
      ctx.beginPath();
      ctx.moveTo(W - bPad - bLen, bPad);
      ctx.lineTo(W - bPad, bPad);
      ctx.lineTo(W - bPad, bPad + bLen);
      ctx.stroke();

      // Bottom-left
      ctx.beginPath();
      ctx.moveTo(bPad + bLen, H - bPad);
      ctx.lineTo(bPad, H - bPad);
      ctx.lineTo(bPad, H - bPad - bLen);
      ctx.stroke();

      // Bottom-right
      ctx.beginPath();
      ctx.moveTo(W - bPad - bLen, H - bPad);
      ctx.lineTo(W - bPad, H - bPad);
      ctx.lineTo(W - bPad, H - bPad - bLen);
      ctx.stroke();

      animId = requestAnimationFrame(draw);
    };

    draw();
    return () => cancelAnimationFrame(animId);
  }, [videoUrl, topic]);

  // ── Real video player ───────────────────────────────────────────────────
  if (videoUrl) {
    return (
      <div className="group relative overflow-hidden rounded-2xl border t-border bg-black shadow-2xl shadow-black/40">
        {/* Top bar */}
        <div className="absolute top-0 inset-x-0 z-10 flex items-center justify-between px-4 py-2.5 bg-gradient-to-b from-black/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300">
          <div className="flex items-center gap-2">
            <div className="h-2 w-2 rounded-full bg-gold animate-pulse" />
            <span className="text-[10px] font-medium text-white/60 tracking-wide uppercase">Now Playing</span>
          </div>
          <span className="text-[10px] font-mono text-white/40">1080p · 30fps</span>
        </div>

        <video
          ref={videoRef}
          src={videoUrl}
          controls
          autoPlay
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          className="w-full"
          style={{ maxHeight: 520 }}
        >
          Your browser does not support the video tag.
        </video>

        {/* Bottom glow accent */}
        <div className="absolute bottom-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-gold/30 to-transparent" />
      </div>
    );
  }

  // ── Placeholder canvas ──────────────────────────────────────────────────
  return (
    <div className="relative overflow-hidden rounded-2xl border t-border t-bg-surface backdrop-blur-sm">
      <canvas
        ref={canvasRef}
        className="w-full"
        style={{ aspectRatio: "16/9" }}
      />
      {/* Bottom accent line */}
      <div className="absolute bottom-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-gold/10 to-transparent" />
    </div>
  );
}
