import sharp, { type Sharp, type Metadata } from "sharp";
import { ServiceError } from "@/lib/api/service-error";

/**
 * Day 6 upload/processing limits and policy - see docs/UPLOADS.md for
 * the full rationale. Node.js runtime only (this module touches
 * `sharp`'s native bindings) - never import this from an Edge runtime
 * route.
 */
export const MAX_UPLOAD_BYTES = 2_097_152; // 2 MiB, exact
export const MAX_OUTPUT_WIDTH = 1200;
export const MAX_DECODED_PIXELS = 16_000_000; // 16 megapixels
export const OUTPUT_FORMAT = "webp" as const;
export const OUTPUT_CONTENT_TYPE = "image/webp";

type AllowedSignatureFormat = "jpeg" | "png" | "webp";

/**
 * Binary-signature ("magic bytes") check - the first of two independent
 * checks a file must pass before it's treated as image data at all. A
 * declared extension or `Content-Type` is never trusted on its own (see
 * OWASP File Upload Cheat Sheet); this inspects the actual leading bytes
 * regardless of what the client claimed. WebP's signature is split
 * across two RIFF container fields (`RIFF` at offset 0, `WEBP` at
 * offset 8) with four arbitrary length bytes between them.
 */
function detectSignatureFormat(buffer: Buffer): AllowedSignatureFormat | null {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "webp";
  }
  return null;
}

export type ProcessedCoverImage = {
  buffer: Buffer;
  width: number;
  height: number;
};

/**
 * Validates and re-encodes an uploaded cover image. This is the single
 * place every upload path (REST route, seed fixture import) funnels
 * through - there is no second, less-validated way to get bytes onto
 * disk as a course cover.
 *
 * Defence in depth, in order:
 *   1. Exact byte-size ceiling (`MAX_UPLOAD_BYTES`), checked before any
 *      decoding work.
 *   2. Binary signature match against the JPEG/PNG/WebP allowlist -
 *      rejects SVG, HTML, scripts, PDFs, GIFs, and renamed-extension
 *      files outright, before they ever reach the image decoder.
 *   3. Actual decoding via `sharp`, bounded to `MAX_DECODED_PIXELS` -
 *      a corrupted/truncated file, or one whose real decoded format
 *      disagrees with its signature, fails here rather than silently
 *      producing garbage output.
 *   4. Multi-frame/animated input rejected explicitly (this project
 *      only ever serves one static cover image).
 *   5. Auto-orientation from EXIF, then proportional resize (never
 *      upscaling), then re-encode to static WebP. Re-encoding - not
 *      passing through the original bytes - is what actually strips
 *      EXIF/metadata and any trailing non-image payload a crafted file
 *      might carry; `sharp` never calls `.withMetadata()` here, which is
 *      what keeps metadata out of the output by default.
 *
 * Every failure is a `ServiceError` with a client-safe message - the
 * underlying `sharp`/libvips error text is never forwarded.
 */
export async function processUploadedCoverImage(
  buffer: Buffer,
): Promise<ProcessedCoverImage> {
  if (buffer.length === 0) {
    throw ServiceError.invalidRequest("The uploaded file is empty.");
  }
  if (buffer.length > MAX_UPLOAD_BYTES) {
    throw ServiceError.payloadTooLarge(
      `Images must be at most ${(MAX_UPLOAD_BYTES / 1024 / 1024).toFixed(0)} MiB.`,
    );
  }

  const signatureFormat = detectSignatureFormat(buffer);
  if (!signatureFormat) {
    throw ServiceError.unsupportedMediaType(
      "Only JPEG, PNG and WebP images are accepted.",
    );
  }

  let pipeline: Sharp;
  let metadata: Metadata;
  try {
    pipeline = sharp(buffer, { failOn: "error", limitInputPixels: MAX_DECODED_PIXELS });
    metadata = await pipeline.metadata();
  } catch {
    throw ServiceError.invalidRequest(
      "This file could not be read as a valid image. It may be corrupted, too large, or an unsupported format.",
    );
  }

  // The decoder's own idea of the format must agree with the signature
  // check above - a file whose magic bytes say "PNG" but whose actual
  // pixel data `sharp` reads as something else (or refuses to read) is
  // rejected rather than processed on good faith.
  if (!metadata.format || !["jpeg", "png", "webp"].includes(metadata.format)) {
    throw ServiceError.unsupportedMediaType(
      "This file's content does not match a supported image format.",
    );
  }
  if (metadata.format !== signatureFormat) {
    throw ServiceError.unsupportedMediaType(
      "This file's declared format does not match its actual content.",
    );
  }
  if ((metadata.pages ?? 1) > 1) {
    throw ServiceError.unsupportedMediaType(
      "Animated or multi-frame images are not supported for course covers.",
    );
  }

  try {
    const { data, info } = await sharp(buffer, {
      failOn: "error",
      limitInputPixels: MAX_DECODED_PIXELS,
    })
      .rotate() // auto-orient from EXIF before the orientation tag is discarded
      .resize({ width: MAX_OUTPUT_WIDTH, withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer({ resolveWithObject: true });

    return { buffer: data, width: info.width, height: info.height };
  } catch {
    throw ServiceError.invalidRequest(
      "This image could not be processed. Please try a different file.",
    );
  }
}
