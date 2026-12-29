export const ACCEPTED_COVER_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ACCEPTED_COVER_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp"];
export const MAX_CLIENT_COVER_BYTES = 2_097_152; // 2 MiB - mirrors the server limit; an early, friendlier check only, not the security boundary.

/**
 * Shared by every cover-choosing UI (the course editor's
 * `CourseCoverUpload` and the creation form's `CourseCoverField`). A
 * client-side usability check only - the server performs the actual
 * signature/decode validation regardless of what this returns (see
 * `processUploadedCoverImage`). Verified empirically that some browsers
 * (WebKit, at least when a file is set programmatically) do not
 * reliably populate a WebP file's `type` as `image/webp` - an empty
 * `type` falls back to checking the filename extension instead of
 * being treated as an immediate rejection, so a genuinely valid WebP
 * upload is never falsely blocked client-side just because the browser
 * didn't report a MIME type for it.
 */
export function looksLikeAcceptedCoverImage(file: File): boolean {
  if (ACCEPTED_COVER_TYPES.includes(file.type)) return true;
  if (file.type !== "") return false;
  const lowerName = file.name.toLowerCase();
  return ACCEPTED_COVER_EXTENSIONS.some((extension) => lowerName.endsWith(extension));
}
