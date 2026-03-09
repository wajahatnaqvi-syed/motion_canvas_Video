"use client";

import { useState } from "react";

interface Props {
  slides: string[];
  onChange: (slides: string[]) => void;
  disabled?: boolean;
  maxSlides?: number;
}

export default function SlideEditor({ slides, onChange, disabled, maxSlides }: Props) {
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");

  const handleEdit = (index: number) => {
    setEditingIndex(index);
    setEditValue(slides[index]);
  };

  const handleSave = () => {
    if (editingIndex === null) return;
    const updated = [...slides];
    updated[editingIndex] = editValue;
    onChange(updated);
    setEditingIndex(null);
    setEditValue("");
  };

  const handleDelete = (index: number) => {
    onChange(slides.filter((_, i) => i !== index));
  };

  const handleAdd = () => {
    onChange([...slides, "New slide — click to edit"]);
  };

  const handleMoveUp = (index: number) => {
    if (index === 0) return;
    const updated = [...slides];
    [updated[index - 1], updated[index]] = [updated[index], updated[index - 1]];
    onChange(updated);
  };

  const handleMoveDown = (index: number) => {
    if (index >= slides.length - 1) return;
    const updated = [...slides];
    [updated[index], updated[index + 1]] = [updated[index + 1], updated[index]];
    onChange(updated);
  };

  return (
    <div className="space-y-4 animate-slide-up">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium t-text">
          Slides ({slides.length})
        </h3>
        <button
          onClick={handleAdd}
          disabled={disabled || (maxSlides !== undefined && slides.length >= maxSlides)}
          className="rounded border t-border px-3 py-1 text-xs t-text-muted hover:border-gold/50 hover:text-gold transition-colors disabled:opacity-40"
          title={maxSlides !== undefined && slides.length >= maxSlides ? `Max ${maxSlides} slides for this duration` : undefined}
        >
          + Add Slide
        </button>
      </div>

      <div className="space-y-2">
        {slides.map((slide, index) => (
          <div
            key={index}
            className="group flex items-start gap-3 rounded-lg border t-border t-bg-card p-3 transition-colors hover:border-gold/20"
          >
            {/* Number */}
            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gold/10 text-xs font-medium text-gold">
              {index + 1}
            </span>

            {/* Content */}
            <div className="flex-1 min-w-0">
              {editingIndex === index ? (
                <div className="space-y-2">
                  <textarea
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    rows={2}
                    className="w-full rounded border t-border t-bg px-3 py-2 text-sm t-text-heading focus:border-gold focus:outline-none resize-none"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleSave();
                      }
                      if (e.key === "Escape") setEditingIndex(null);
                    }}
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={handleSave}
                      className="rounded bg-gold/20 px-3 py-1 text-xs text-gold hover:bg-gold/30"
                    >
                      Save
                    </button>
                    <button
                      onClick={() => setEditingIndex(null)}
                      className="rounded px-3 py-1 text-xs t-text-muted hover:t-text"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <p
                  className="text-sm t-text leading-relaxed cursor-pointer hover:t-text-heading"
                  onClick={() => !disabled && handleEdit(index)}
                >
                  {slide}
                </p>
              )}
            </div>

            {/* Actions */}
            {editingIndex !== index && !disabled && (
              <div className="flex shrink-0 gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  onClick={() => handleMoveUp(index)}
                  disabled={index === 0}
                  className="rounded p-1 t-text-muted hover:t-text disabled:opacity-20"
                  title="Move up"
                >
                  ↑
                </button>
                <button
                  onClick={() => handleMoveDown(index)}
                  disabled={index >= slides.length - 1}
                  className="rounded p-1 t-text-muted hover:t-text disabled:opacity-20"
                  title="Move down"
                >
                  ↓
                </button>
                <button
                  onClick={() => handleEdit(index)}
                  className="rounded p-1 t-text-muted hover:text-gold"
                  title="Edit"
                >
                  ✎
                </button>
                <button
                  onClick={() => handleDelete(index)}
                  className="rounded p-1 t-text-muted hover:text-red-400"
                  title="Delete"
                >
                  ×
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
