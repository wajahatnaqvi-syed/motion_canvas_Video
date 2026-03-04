"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { startRender } from "@/lib/api";
import TopicForm from "@/components/TopicForm";
import ImageUpload from "@/components/ImageUpload";

const PIPELINE_ITEMS = [
  {
    icon: "📝",
    title: "AI Content",
    desc: "Gemini generates slides",
    color: "from-blue-500/10 to-blue-500/5",
    border: "border-blue-500/10",
  },
  {
    icon: "🎨",
    title: "AI Image",
    desc: "ComfyUI creates the background",
    color: "from-purple-500/10 to-purple-500/5",
    border: "border-purple-500/10",
  },
  {
    icon: "🎬",
    title: "Render",
    desc: "Motion Canvas animates frames",
    color: "from-gold/10 to-gold/5",
    border: "border-gold/10",
  },
  {
    icon: "📦",
    title: "Encode",
    desc: "FFmpeg creates the final MP4",
    color: "from-green-500/10 to-green-500/5",
    border: "border-green-500/10",
  },
];

export default function HomePage() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStartRender = async (data: {
    topic: string;
    slides: string[];
    circleColor: string;
    bgColor: string;
    skipImage: boolean;
    skipAudio: boolean;
    duration: number;
  }) => {
    setError(null);
    setIsLoading(true);

    try {
      const result = await startRender({
        topic: data.topic,
        slides: data.slides.length > 0 ? data.slides : undefined,
        circle_color: data.circleColor,
        bg_color: data.bgColor,
        skip_image: data.skipImage,
        skip_audio: data.skipAudio,
        duration: data.duration,
      });

      router.push(`/render/${result.job_id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start render");
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-12 animate-fade-in">
      {/* Hero section */}
      <div className="text-center space-y-4 pt-6 pb-2">
        <div className="inline-flex items-center gap-2 rounded-full bg-gold/5 border border-gold/10 px-4 py-1.5 mb-2">
          <div className="h-1.5 w-1.5 rounded-full bg-gold animate-pulse" />
          <span className="text-[11px] font-medium text-gold tracking-wide">AI-POWERED VIDEO GENERATION</span>
        </div>
        <h1 className="text-4xl sm:text-5xl font-bold t-text-heading tracking-tight leading-tight">
          Turn Any Topic Into a<br />
          <span className="bg-gradient-to-r from-gold via-gold-light to-gold bg-clip-text text-transparent">
            Cinematic Video
          </span>
        </h1>
        <p className="mx-auto max-w-xl text-sm t-text-faint leading-relaxed">
          Enter your topic below and our AI pipeline will generate educational slides,
          a cinematic background image, and render a stunning animated video — fully automated.
        </p>
      </div>

      {/* Main content grid */}
      <div className="grid gap-8 lg:grid-cols-[1fr,380px]">
        {/* Left column — form */}
        <div className="space-y-6">
          {/* Form card */}
          <div className="rounded-2xl border t-border t-bg-card backdrop-blur-sm p-6 sm:p-8 space-y-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gold/10">
                <svg className="h-4 w-4 text-gold" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                </svg>
              </div>
              <div>
                <h2 className="text-base font-semibold t-text-heading">Create New Video</h2>
                <p className="text-[11px] t-text-faint">Fill in your topic and customize options</p>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3 text-sm text-red-400 flex items-center gap-2">
                <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                {error}
              </div>
            )}

            <TopicForm onStartRender={handleStartRender} isLoading={isLoading} />
          </div>

          {/* Image upload card */}
          <div className="rounded-2xl border t-border t-bg-card backdrop-blur-sm p-6">
            <ImageUpload disabled={isLoading} />
          </div>
        </div>

        {/* Right column — pipeline + info */}
        <div className="space-y-6">
          {/* Pipeline steps */}
          <div className="rounded-2xl border t-border t-bg-card backdrop-blur-sm p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-widest text-gold/80">
                Pipeline
              </h3>
              <span className="text-[10px] t-text-faint font-mono">4 steps</span>
            </div>

            <div className="space-y-3">
              {PIPELINE_ITEMS.map((item, i) => (
                <div
                  key={i}
                  className={`flex items-center gap-4 rounded-xl bg-gradient-to-r ${item.color} border ${item.border} p-3.5 transition-all hover:scale-[1.01]`}
                >
                  <div className="text-xl">{item.icon}</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium t-text-heading">{item.title}</p>
                    <p className="text-[11px] t-text-faint">{item.desc}</p>
                  </div>
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-white/5 text-[10px] font-mono t-text-faint">
                    {i + 1}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Output info */}
          <div className="rounded-2xl border t-border t-bg-card backdrop-blur-sm p-6 space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-widest text-gold/80">
              Output
            </h3>
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: "Resolution", value: "1080p" },
                { label: "Frame Rate", value: "30 fps" },
                { label: "Slides", value: "2-10" },
                { label: "Duration", value: "10s-2m" },
              ].map((stat) => (
                <div key={stat.label} className="rounded-lg t-bg-surface border t-border p-3 text-center">
                  <p className="text-lg font-bold t-text-heading font-mono">{stat.value}</p>
                  <p className="text-[10px] t-text-faint uppercase tracking-wider mt-0.5">{stat.label}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Quick tips */}
          <div className="rounded-2xl border t-border t-bg-surface p-5 space-y-3">
            <h3 className="text-[10px] font-semibold uppercase tracking-widest t-text-faint">
              Tips
            </h3>
            <ul className="space-y-2 text-[11px] t-text-muted leading-relaxed">
              <li className="flex items-start gap-2">
                <span className="text-gold mt-0.5">&#x2022;</span>
                Keep topics specific for better AI-generated content
              </li>
              <li className="flex items-start gap-2">
                <span className="text-gold mt-0.5">&#x2022;</span>
                Use &quot;Preview Content&quot; to review slides before rendering
              </li>
              <li className="flex items-start gap-2">
                <span className="text-gold mt-0.5">&#x2022;</span>
                Upload a custom background to skip AI image generation
              </li>
              <li className="flex items-start gap-2">
                <span className="text-gold mt-0.5">&#x2022;</span>
                Rendering takes ~2-4 minutes depending on complexity
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
