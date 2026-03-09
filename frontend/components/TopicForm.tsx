"use client";

import { useState } from "react";
import { generateContent } from "@/lib/api";
import type { ContentResponse } from "@/lib/types";
import SlideEditor from "./SlideEditor";

const DURATION_PRESETS = [
  { label: "3s", value: 3, slides: 1 },
  { label: "10s", value: 10, slides: 3 },
  { label: "20s", value: 20, slides: 3 },
  { label: "1 min", value: 60, slides: 6 },
  { label: "2 min", value: 120, slides: 10 },
];

interface Props {
  onStartRender: (data: {
    topic: string;
    slides: string[];
    circleColor: string;
    bgColor: string;
    skipImage: boolean;
    skipAudio: boolean;
    duration: number;
  }) => void;
  isLoading: boolean;
}

const TOPIC_SUGGESTIONS = [
  "What is Machine Learning?",
  "How Does the Internet Work?",
  "The Solar System Explained",
  "Introduction to Blockchain",
  "How AI is Changing the World",
];

export default function TopicForm({ onStartRender, isLoading }: Props) {
  const [topic, setTopic] = useState("");
  const [circleColor, setCircleColor] = useState("#D4AF37");
  const [bgColor, setBgColor] = useState("#08090d");
  const [skipImage, setSkipImage] = useState(false);
  const [skipAudio, setSkipAudio] = useState(false);
  const [duration, setDuration] = useState(60);
  const [slides, setSlides] = useState<string[]>([]);
  const [imagePrompt, setImagePrompt] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSlideEditor, setShowSlideEditor] = useState(false);

  const handleGeneratePreview = async () => {
    if (!topic.trim()) return;
    setError(null);
    setIsGenerating(true);

    try {
      const preset = DURATION_PRESETS.find((p) => p.value === duration);
      const content: ContentResponse = await generateContent(
        topic.trim(),
        preset?.slides ?? 6,
      );
      setSlides(content.slides);
      setImagePrompt(content.image_prompt);
      setShowSlideEditor(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate content");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSubmit = () => {
    if (!topic.trim()) return;
    onStartRender({
      topic: topic.trim(),
      slides: slides.length > 0 ? slides : [],
      circleColor,
      bgColor,
      skipImage,
      skipAudio,
      duration,
    });
  };

  return (
    <div className="space-y-6">
      {/* Topic input */}
      <div className="space-y-2.5">
        <label htmlFor="topic" className="flex items-center gap-2 text-sm font-medium t-text">
          <svg className="h-3.5 w-3.5 text-gold/60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
          </svg>
          Topic
        </label>
        <div className="relative">
          <input
            id="topic"
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g. What is Machine Learning?"
            className="w-full rounded-xl border t-border t-bg-surface px-4 py-3.5 t-text-heading placeholder-gray-500 focus:border-gold/50 focus:outline-none focus:ring-1 focus:ring-gold/20 transition-all duration-300"
            disabled={isLoading}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !isGenerating && !isLoading) {
                handleGeneratePreview();
              }
            }}
          />
          {topic.trim() && (
            <button
              onClick={() => setTopic("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 t-text-faint hover:t-text-muted transition-colors"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {/* Quick suggestions */}
        {!topic && !showSlideEditor && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {TOPIC_SUGGESTIONS.map((suggestion) => (
              <button
                key={suggestion}
                onClick={() => setTopic(suggestion)}
                disabled={isLoading}
                className="rounded-lg t-bg-surface border t-border px-2.5 py-1 text-[11px] t-text-muted hover:text-gold hover:border-gold/20 transition-all duration-200 disabled:opacity-40"
              >
                {suggestion}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Duration selector */}
      <div className="space-y-2">
        <label className="flex items-center gap-2 text-[11px] font-medium t-text-muted uppercase tracking-wider">
          <svg className="h-3 w-3 text-gold/60" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Duration
        </label>
        <div className="flex gap-2">
          {DURATION_PRESETS.map((preset) => (
            <button
              key={preset.value}
              onClick={() => {
                setDuration(preset.value);
                // Trim slides to match the new duration's max slide count
                if (slides.length > preset.slides) {
                  setSlides(slides.slice(0, preset.slides));
                }
              }}
              disabled={isLoading}
              className={`rounded-lg px-4 py-2 text-sm font-medium transition-all duration-200 ${
                duration === preset.value
                  ? "bg-gold/20 text-gold border border-gold/40 shadow-sm shadow-gold/10"
                  : "t-bg-surface t-text-muted border t-border hover:border-gold/20 hover:text-gold"
              } disabled:opacity-40`}
            >
              {preset.label}
              <span className="block text-[9px] t-text-faint font-normal mt-0.5">
                {preset.slides} slides
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Options row */}
      <div className="flex flex-wrap items-center gap-4">
        {/* Accent color */}
        <div className="flex items-center gap-2.5">
          <label className="text-[11px] font-medium t-text-muted uppercase tracking-wider">
            Accent
          </label>
          <div className="relative">
            <input
              type="color"
              value={circleColor}
              onChange={(e) => setCircleColor(e.target.value)}
              className="h-8 w-8 cursor-pointer rounded-lg border t-border bg-transparent"
              disabled={isLoading}
            />
          </div>
          <span className="text-[10px] t-text-faint font-mono">{circleColor}</span>
        </div>

        <div className="h-4 w-px t-border" />

        {/* Background color */}
        <div className="flex items-center gap-2.5">
          <label className="text-[11px] font-medium t-text-muted uppercase tracking-wider">
            Background
          </label>
          <div className="flex items-center gap-1.5">
            {["#08090d", "#0f172a", "#1a1a2e", "#0d1b2a", "#1b1f3b", "#2d1b2e"].map((c) => (
              <button
                key={c}
                onClick={() => setBgColor(c)}
                disabled={isLoading}
                className={`h-6 w-6 rounded-md border-2 transition-all duration-200 ${
                  bgColor === c
                    ? "border-gold scale-110 shadow-md shadow-gold/20"
                    : "t-border hover:border-gray-500"
                }`}
                style={{ backgroundColor: c }}
                title={c}
              />
            ))}
            <input
              type="color"
              value={bgColor}
              onChange={(e) => setBgColor(e.target.value)}
              className="h-6 w-6 cursor-pointer rounded-md border t-border bg-transparent"
              disabled={isLoading}
              title="Custom color"
            />
          </div>
        </div>

        <div className="h-4 w-px t-border" />

        {/* Skip audio toggle */}
        <label className="flex items-center gap-2 cursor-pointer group">
          <div className="relative">
            <input
              type="checkbox"
              checked={skipAudio}
              onChange={(e) => setSkipAudio(e.target.checked)}
              className="peer sr-only"
              disabled={isLoading}
            />
            <div className="h-5 w-9 rounded-full bg-gray-300 dark:bg-dark-border transition-colors peer-checked:bg-gold/30" />
            <div className="absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-gray-500 transition-all peer-checked:translate-x-4 peer-checked:bg-gold" />
          </div>
          <span className="text-[11px] t-text-muted group-hover:t-text transition-colors">
            Skip AI voice
          </span>
        </label>
      </div>

      {/* Error */}
      {error && (
        <div className="rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3 text-sm text-red-400 flex items-center gap-2">
          <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          {error}
        </div>
      )}

      {/* Action buttons */}
      <div className="flex gap-3 pt-2">
        <button
          onClick={handleGeneratePreview}
          disabled={!topic.trim() || isGenerating || isLoading}
          className="rounded-xl border t-border t-bg-surface px-5 py-3 text-sm font-medium t-text-muted hover:border-gold/30 hover:text-gold hover:bg-gold/5 transition-all duration-300 disabled:opacity-30 disabled:cursor-not-allowed"
        >
          {isGenerating ? (
            <span className="flex items-center gap-2">
              <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Generating…
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
              </svg>
              Preview
            </span>
          )}
        </button>

        <button
          onClick={handleSubmit}
          disabled={!topic.trim() || isLoading}
          className="flex-1 rounded-xl bg-gradient-to-r from-gold-dark via-gold to-gold-light px-6 py-3 text-sm font-bold text-dark hover:shadow-lg hover:shadow-gold/20 transition-all duration-300 hover:scale-[1.01] disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:scale-100"
        >
          {isLoading ? (
            <span className="flex items-center justify-center gap-2">
              <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Starting Pipeline…
            </span>
          ) : (
            <span className="flex items-center justify-center gap-2">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              Generate Video
            </span>
          )}
        </button>
      </div>

      {/* AI-generated image prompt */}
      {imagePrompt && (
        <div className="rounded-xl border t-border t-bg-surface p-4 animate-fade-in">
          <div className="flex items-center gap-2 mb-2">
            <span className="text-gold text-sm">🎨</span>
            <h3 className="text-[10px] font-semibold uppercase tracking-widest text-gold/70">
              AI Image Prompt
            </h3>
          </div>
          <p className="text-[12px] t-text-muted leading-relaxed">{imagePrompt}</p>
        </div>
      )}

      {/* Slide editor */}
      {showSlideEditor && (
        <SlideEditor
          slides={slides}
          onChange={setSlides}
          disabled={isLoading}
          maxSlides={DURATION_PRESETS.find((p) => p.value === duration)?.slides ?? 10}
        />
      )}
    </div>
  );
}
