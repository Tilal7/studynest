import { randomUUID } from "node:crypto";
import path from "node:path";
import { mkdir, writeFile, readFile, unlink } from "node:fs/promises";
import { redactSensitiveText, isProductionLogging } from "@/lib/security/redact";
import { OUTPUT_FORMAT } from "./image-processing";

/**
 * Every stored cover key matches exactly this shape: a server-generated
 * UUID plus the fixed output extension. Never derived from a client-
 * supplied filename. Validated before any filesystem access - a key
 * that doesn't match this pattern is rejected outright, not sanitised
 * and retried, closing off directory traversal, absolute-path
 * injection, and Windows-specific path tricks (`..\\`, drive letters,
 * UNC prefixes, alternate data streams) at the parsing stage rather
 * than relying on path resolution alone to save us.
 */
const COVER_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

export function isValidCoverKey(key: string): boolean {
  return COVER_KEY_PATTERN.test(key);
}

/**
 * Resolves the trusted storage root. `COURSE_COVERS_DIR` lets tests (and
 * genuinely useful deployments) point at an isolated directory; the
 * default lives outside both the public webroot and any source
 * directory, at the project root, so uploaded content is never served
 * as a static asset or imported as a module. This directory is
 * gitignored (see docs/UPLOADS.md) - it holds runtime uploads only,
 * never approved sample fixtures (those live under tracked
 * prisma/fixtures/course-covers/ instead).
 */
export function getCoversRoot(): string {
  const configured = process.env.COURSE_COVERS_DIR;
  // turbopackIgnore: this directory is runtime-only storage (the
  // deployed server reads/writes files here, it never needs to BUNDLE
  // anything from it) - without the ignore comment, Turbopack's build
  // tracer treats the dynamic env-var argument as "might reference any
  // file in the project" and traces/includes the entire source tree
  // into the server output, which is neither needed nor desired here.
  return configured
    ? path.resolve(/* turbopackIgnore: true */ process.cwd(), configured)
    : path.resolve(process.cwd(), "uploads", "course-covers");
}

/**
 * Resolves `key` to an absolute path and re-verifies the result is
 * still inside the trusted root before returning it - defence in depth
 * on top of the key-format check above, so even a future bug that let a
 * malformed key reach this function could not escape the storage
 * directory (no symlink inside `uploads/course-covers` is ever created
 * by this project, so this also closes the symlink-escape case by
 * construction, not just by path-string comparison).
 */
function resolveCoverPath(key: string): string {
  if (!isValidCoverKey(key)) {
    throw new Error(`Refusing to resolve an invalid cover storage key: ${key}`);
  }
  const root = getCoversRoot();
  const resolved = path.resolve(root, key);
  const relative = path.relative(root, resolved);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Resolved cover path escaped the trusted storage root.");
  }
  return resolved;
}

/** Generates a brand-new, never-before-used storage key for this process. */
export function generateCoverKey(): string {
  return `${randomUUID()}.${OUTPUT_FORMAT}`;
}

/**
 * Writes a processed cover image under a freshly generated key and
 * returns that key. Uses exclusive ("wx") creation - a UUID collision
 * is astronomically unlikely, but failing loudly on one (rather than
 * silently overwriting an unrelated file) is the correct, cheap
 * behaviour regardless. Caller is responsible for only persisting the
 * returned key after this resolves successfully.
 */
export async function writeCoverFile(buffer: Buffer): Promise<string> {
  const root = getCoversRoot();
  await mkdir(root, { recursive: true });

  const key = generateCoverKey();
  const filePath = resolveCoverPath(key);
  await writeFile(filePath, buffer, { flag: "wx" });
  return key;
}

export async function readCoverFile(key: string): Promise<Buffer | null> {
  if (!isValidCoverKey(key)) return null;
  try {
    return await readFile(resolveCoverPath(key));
  } catch {
    return null;
  }
}

/**
 * Best-effort deletion - never throws. A cleanup failure (permissions,
 * the file already being gone, a transient disk error) is logged, not
 * surfaced to the caller: losing track of one orphaned file on disk is
 * an acceptable, documented limitation (see docs/UPLOADS.md "Storage
 * limitations and orphan cleanup"); silently treating a database
 * mutation that already succeeded as failed because a file delete
 * afterward didn't work would be a much worse outcome.
 */
export async function deleteCoverFile(key: string | null | undefined): Promise<void> {
  if (!key || !isValidCoverKey(key)) return;
  try {
    await unlink(resolveCoverPath(key));
  } catch (error) {
    // `key` is already validated against the fixed UUID+extension
    // pattern above, so it carries no injection risk itself - but the
    // underlying fs error's `message` can include the full resolved
    // filesystem path and, depending on the platform/driver, other
    // environment detail that doesn't belong in a log line without
    // review. In production, only the fixed `name` classification is
    // logged - never `message`, even redacted (src/lib/security/redact.ts's
    // `isProductionLogging` - pattern-based redaction can't guarantee
    // completeness against free text that doesn't match a known secret
    // shape). In development/test, the redacted message is retained for
    // local debugging.
    const name = error instanceof Error ? error.name : typeof error;
    console.error(
      `[cover-storage] failed to delete cover file ${key}:`,
      isProductionLogging()
        ? { name }
        : {
            name,
            message:
              error instanceof Error
                ? redactSensitiveText(error.message)
                : redactSensitiveText(String(error)),
          },
    );
  }
}
