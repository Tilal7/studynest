"use client";

import { useEffect, useRef, useState } from "react";
import {
  looksLikeAcceptedCoverImage,
  MAX_CLIENT_COVER_BYTES,
} from "@/lib/courses/cover-client-validation";

/**
 * The create-course form's cover field: choose + preview only, no
 * upload/replace/remove actions (there is no course to attach to yet -
 * the chosen `File` travels inside the surrounding form's own
 * `FormData` to `createCourseAction`, which validates, processes, and
 * attaches it only after the course row itself is created). A local
 * preview appears the instant a file is chosen, via
 * `URL.createObjectURL`, never uploaded just to preview it - the same
 * pattern `CourseCoverUpload` (the edit-page equivalent) already uses.
 */
export function CourseCoverField({ error }: { error?: string }) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [clientError, setClientError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  function handleFileChosen(file: File | null) {
    setClientError(null);
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setPreviewUrl(null);
    if (!file) return;

    if (!looksLikeAcceptedCoverImage(file)) {
      setClientError("Only JPEG, PNG and WebP images are accepted.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    if (file.size === 0) {
      setClientError("The selected file is empty.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    if (file.size > MAX_CLIENT_COVER_BYTES) {
      setClientError("Images must be at most 2 MiB.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    setPreviewUrl(url);
  }

  const message = clientError ?? error;

  return (
    <div className="flex flex-col gap-3">
      <span className="block text-sm font-medium text-ink">Cover image (optional)</span>

      {previewUrl && (
        <div className="overflow-hidden rounded-lg border border-border">
          {/* eslint-disable-next-line @next/next/no-img-element -- local object-URL preview, not a servable asset. */}
          <img src={previewUrl} alt="" className="aspect-video w-full object-cover" />
        </div>
      )}

      <p className="text-xs text-ink-muted">
        JPEG, PNG or WebP, up to 2 MiB. Recommended aspect ratio 16:9 - images are resized
        and re-encoded automatically. You can also add or change this later from the
        course editor.
      </p>

      <label
        htmlFor="cover-file-input"
        className="inline-flex w-fit cursor-pointer items-center justify-center rounded-lg border border-border px-4 py-2 text-sm font-semibold text-ink transition-colors hover:border-forest/50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-forest"
      >
        Choose image
        <input
          ref={inputRef}
          id="cover-file-input"
          name="cover"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={(event) => handleFileChosen(event.target.files?.[0] ?? null)}
        />
      </label>

      <div role={message ? "alert" : undefined} aria-live="polite">
        {message && (
          <p className="rounded-lg border border-error/30 bg-error-soft px-4 py-2 text-sm font-medium text-error">
            {message}
          </p>
        )}
      </div>
    </div>
  );
}
