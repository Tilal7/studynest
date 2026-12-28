"use client";

import { useEffect, useRef, useState } from "react";
import type { Category } from "@prisma/client";
import type { CourseCoverDTO } from "@/types/course";
import { CategoryPlaceholder } from "./course-cover-image";
import { cn } from "@/lib/cn";

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ACCEPTED_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];
const MAX_CLIENT_BYTES = 2_097_152; // 2 MiB - mirrors the server limit; an early, friendlier check only, not the security boundary.

/**
 * This is a client-side usability check only - the server performs the
 * actual signature/decode validation regardless of what this returns
 * (see `processUploadedCoverImage`). Verified empirically that some
 * browsers (WebKit, at least when a file is set programmatically) do
 * not reliably populate a WebP file's `type` as `image/webp` - an empty
 * `type` falls back to checking the filename extension instead of
 * being treated as an immediate rejection, so a genuinely valid WebP
 * upload is never falsely blocked client-side just because the
 * browser didn't report a MIME type for it.
 */
function looksLikeAcceptedImage(file: File): boolean {
  if (ACCEPTED_TYPES.includes(file.type)) return true;
  if (file.type !== "") return false;
  const lowerName = file.name.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((extension) => lowerName.endsWith(extension));
}

type Status = "idle" | "uploading" | "removing" | "success" | "error";

/**
 * Self-contained cover-image manager for the course editor: file choice,
 * immediate local preview, upload, replace, and remove, all against the
 * real `POST`/`DELETE /api/courses/[slug]/cover` routes (see
 * docs/API.md). A local preview is shown the instant a file is chosen -
 * via `URL.createObjectURL`, never uploaded just to preview it - and is
 * only replaced by the real served image once the upload actually
 * succeeds.
 */
export function CourseCoverUpload({
  slug,
  initialCover,
  category,
}: {
  slug: string;
  initialCover: CourseCoverDTO | null;
  category: Category;
}) {
  const [cover, setCover] = useState(initialCover);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [hasPendingFile, setHasPendingFile] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef<string | null>(null);

  // Revoke whatever object URL is currently held whenever it's replaced
  // or the component unmounts - otherwise each new preview leaks the
  // previous one for the lifetime of the page.
  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  function resetPreview() {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setPreviewUrl(null);
    setHasPendingFile(false);
  }

  function handleFileChosen(file: File | null) {
    setMessage(null);
    if (!file) return;

    if (!looksLikeAcceptedImage(file)) {
      setStatus("error");
      setMessage("Only JPEG, PNG and WebP images are accepted.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    if (file.size === 0) {
      setStatus("error");
      setMessage("The selected file is empty.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    if (file.size > MAX_CLIENT_BYTES) {
      setStatus("error");
      setMessage("Images must be at most 2 MiB.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    setPreviewUrl(url);
    setHasPendingFile(true);
    setStatus("idle");
  }

  async function handleUpload() {
    const file = inputRef.current?.files?.[0];
    if (!file) return;

    setStatus("uploading");
    setMessage(null);
    try {
      const formData = new FormData();
      formData.set("cover", file);
      const response = await fetch(`/api/courses/${slug}/cover`, {
        method: "POST",
        body: formData,
      });
      const body = await response.json();
      if (!response.ok || !body.success) {
        setStatus("error");
        setMessage(body?.error?.message ?? "This image could not be uploaded.");
        return;
      }

      setCover(body.data.cover);
      resetPreview();
      if (inputRef.current) inputRef.current.value = "";
      setStatus("success");
      setMessage("Cover image saved.");
    } catch {
      setStatus("error");
      setMessage("Could not reach the server. Please try again.");
    }
  }

  async function handleRemove() {
    setStatus("removing");
    setMessage(null);
    try {
      const response = await fetch(`/api/courses/${slug}/cover`, { method: "DELETE" });
      const body = await response.json();
      if (!response.ok || !body.success) {
        setStatus("error");
        setMessage(body?.error?.message ?? "Could not remove the cover image.");
        return;
      }
      setCover(null);
      resetPreview();
      if (inputRef.current) inputRef.current.value = "";
      setStatus("success");
      setMessage("Cover image removed.");
    } catch {
      setStatus("error");
      setMessage("Could not reach the server. Please try again.");
    }
  }

  const isBusy = status === "uploading" || status === "removing";

  return (
    <div className="flex flex-col gap-3">
      <span className="block text-sm font-medium text-ink">Cover image</span>

      <div className="overflow-hidden rounded-lg border border-border">
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- local object-URL preview, not a servable asset.
          <img src={previewUrl} alt="" className="aspect-video w-full object-cover" />
        ) : cover ? (
          // eslint-disable-next-line @next/next/no-img-element -- see CourseCoverImage: direct route, not next/image, for authorisation-respecting delivery.
          <img
            src={`/api/courses/${slug}/cover/${cover.key}`}
            alt=""
            className="aspect-video w-full object-cover"
          />
        ) : (
          <CategoryPlaceholder category={category} />
        )}
      </div>

      <p className="text-xs text-ink-muted">
        JPEG, PNG or WebP, up to 2 MiB. Recommended aspect ratio 16:9 - images are resized
        and re-encoded automatically.
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <label
          htmlFor="cover-file-input"
          className="inline-flex cursor-pointer items-center justify-center rounded-lg border border-border px-4 py-2 text-sm font-semibold text-ink transition-colors hover:border-forest/50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-forest"
        >
          {cover ? "Choose replacement" : "Choose image"}
          <input
            ref={inputRef}
            id="cover-file-input"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(event) => handleFileChosen(event.target.files?.[0] ?? null)}
          />
        </label>

        {hasPendingFile && (
          <button
            type="button"
            onClick={handleUpload}
            disabled={isBusy}
            aria-busy={status === "uploading"}
            className={cn(
              "inline-flex items-center justify-center rounded-lg bg-forest px-4 py-2 text-sm font-semibold text-canvas-raised transition-colors hover:bg-forest-dark",
              isBusy && "cursor-not-allowed opacity-70",
            )}
          >
            {status === "uploading" ? "Saving…" : "Save cover"}
          </button>
        )}

        {cover && !hasPendingFile && (
          <button
            type="button"
            onClick={handleRemove}
            disabled={isBusy}
            aria-busy={status === "removing"}
            className={cn(
              "inline-flex items-center justify-center rounded-lg border border-error/30 px-4 py-2 text-sm font-semibold text-error transition-colors hover:bg-error-soft",
              isBusy && "cursor-not-allowed opacity-70",
            )}
          >
            {status === "removing" ? "Removing…" : "Remove cover"}
          </button>
        )}
      </div>

      <div role={status === "error" ? "alert" : "status"} aria-live="polite">
        {status === "error" && message && (
          <p className="rounded-lg border border-error/30 bg-error-soft px-4 py-2 text-sm font-medium text-error">
            {message}
          </p>
        )}
        {status === "success" && message && (
          <p className="rounded-lg border border-forest/30 bg-forest/10 px-4 py-2 text-sm font-medium text-forest">
            {message}
          </p>
        )}
      </div>
    </div>
  );
}
