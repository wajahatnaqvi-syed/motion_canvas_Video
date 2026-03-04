"use client";

import { useParams } from "next/navigation";
import RenderProgress from "@/components/RenderProgress";
import VideoPreview from "@/components/VideoPreview";
import { getDownloadUrl } from "@/lib/api";
import { useState, useEffect } from "react";
import { getRenderStatus } from "@/lib/api";
import type { RenderStatus } from "@/lib/types";

export default function RenderJobPage() {
  const params = useParams();
  const jobId = params.jobId as string;

  const [status, setStatus] = useState<RenderStatus | null>(null);

  useEffect(() => {
    let isMounted = true;

    const poll = async () => {
      try {
        const data = await getRenderStatus(jobId);
        if (isMounted) setStatus(data);
        if (data.status === "complete" || data.status === "failed") return;
        setTimeout(poll, 3000);
      } catch {
        // RenderProgress handles errors
      }
    };

    poll();
    return () => {
      isMounted = false;
    };
  }, [jobId]);

  const isComplete = status?.status === "complete";
  const isFailed = status?.status === "failed";

  return (
    <div className="mx-auto max-w-3xl space-y-8 animate-fade-in">
      {/* Top bar */}
      <div className="flex items-center justify-between">
        <a
          href="/"
          className="inline-flex items-center gap-2 text-sm t-text-faint hover:text-gold transition-colors duration-200 group"
        >
          <svg className="h-4 w-4 group-hover:-translate-x-0.5 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          New Video
        </a>

        {status && (
          <div className="flex items-center gap-2">
            <div className={`h-2 w-2 rounded-full ${
              isComplete ? "bg-green-500" : isFailed ? "bg-red-500" : "bg-gold animate-pulse"
            }`} />
            <span className="text-[11px] font-medium t-text-muted uppercase tracking-wider">
              {isComplete ? "Complete" : isFailed ? "Failed" : "Processing"}
            </span>
          </div>
        )}
      </div>

      {/* Video preview — shows when complete */}
      {isComplete && status.video_url && (
        <div className="animate-scale-in">
          <VideoPreview
            videoUrl={getDownloadUrl(jobId)}
            topic={status.topic}
            slideAudioFiles={status.slide_audio_files}
          />
        </div>
      )}

      {/* Progress tracker card */}
      <div className="rounded-2xl border t-border t-bg-card backdrop-blur-sm overflow-hidden">
        {/* Subtle shimmer border on active */}
        {!isComplete && !isFailed && (
          <div className="h-px w-full bg-gradient-to-r from-transparent via-gold/30 to-transparent shimmer" />
        )}
        <div className="p-6 sm:p-8">
          <RenderProgress jobId={jobId} />
        </div>
      </div>

      {/* Job metadata */}
      {status && (
        <div className="rounded-xl border t-border t-bg-surface p-4 flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex items-center gap-2">
            <span className="text-[10px] t-text-dim uppercase tracking-wider">Job</span>
            <span className="text-[11px] t-text-muted font-mono">{jobId}</span>
          </div>
          <div className="h-3 w-px t-border" />
          <div className="flex items-center gap-2">
            <span className="text-[10px] t-text-dim uppercase tracking-wider">Created</span>
            <span className="text-[11px] t-text-muted font-mono">
              {new Date(status.created_at).toLocaleString()}
            </span>
          </div>
          {status.slides_count > 0 && (
            <>
              <div className="h-3 w-px t-border" />
              <div className="flex items-center gap-2">
                <span className="text-[10px] t-text-dim uppercase tracking-wider">Slides</span>
                <span className="text-[11px] t-text-muted font-mono">{status.slides_count}</span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
