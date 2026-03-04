"use client";

import { useCallback, useState } from "react";
import { uploadImage } from "@/lib/api";

interface Props {
  onUploaded?: (imageUrl: string) => void;
  disabled?: boolean;
}

export default function ImageUpload({ onUploaded, disabled }: Props) {
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("image/")) {
        setError("Only image files are allowed");
        return;
      }
      if (file.size > 20 * 1024 * 1024) {
        setError("File must be under 20 MB");
        return;
      }

      setError(null);
      setIsUploading(true);

      try {
        const result = await uploadImage(file);
        setUploadedUrl(result.image_url);
        onUploaded?.(result.image_url);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Upload failed");
      } finally {
        setIsUploading(false);
      }
    },
    [onUploaded]
  );

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  };

  return (
    <div className="space-y-3">
      <label className="block text-sm font-medium t-text">
        Custom Background Image
      </label>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center rounded-lg border-2 border-dashed p-6 transition-colors ${
          isDragging
            ? "border-gold bg-gold/5"
            : "border-dark-border hover:border-gold/20"
        } ${disabled ? "opacity-40 pointer-events-none" : "cursor-pointer"}`}
        onClick={() => {
          if (!disabled) document.getElementById("image-upload-input")?.click();
        }}
      >
        {isUploading ? (
          <div className="flex items-center gap-2 t-text-muted">
            <svg className="h-5 w-5 animate-spin" viewBox="0 0 24 24" fill="none">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            Uploading…
          </div>
        ) : uploadedUrl ? (
          <div className="text-center">
            <span className="text-green-400 text-sm">✓ Image uploaded</span>
            <p className="mt-1 text-xs t-text-muted">Click or drag to replace</p>
          </div>
        ) : (
          <div className="text-center">
            <svg className="mx-auto h-8 w-8 t-text-faint" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5" />
            </svg>
            <p className="mt-2 text-sm t-text-muted">
              Drop an image here or <span className="text-gold">browse</span>
            </p>
            <p className="mt-1 text-xs t-text-faint">PNG, JPG up to 20 MB</p>
          </div>
        )}

        <input
          id="image-upload-input"
          type="file"
          accept="image/*"
          onChange={handleChange}
          className="hidden"
          disabled={disabled}
        />
      </div>

      {error && (
        <p className="text-xs text-red-400">{error}</p>
      )}
    </div>
  );
}
