import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  writeCoverFile,
  readCoverFile,
  deleteCoverFile,
  isValidCoverKey,
  generateCoverKey,
  getCoversRoot,
} from "@/server/media/cover-storage";

/**
 * Exercises filesystem safety in complete isolation - a fresh temp
 * directory per test file (never the developer's real `uploads/`
 * directory), set via `COURSE_COVERS_DIR` before any module here is
 * imported.
 */
describe("cover-storage", () => {
  let tempDir: string;
  let previousEnv: string | undefined;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "studynest-cover-storage-"));
    previousEnv = process.env.COURSE_COVERS_DIR;
    process.env.COURSE_COVERS_DIR = tempDir;
  });

  afterEach(async () => {
    process.env.COURSE_COVERS_DIR = previousEnv;
    await rm(tempDir, { recursive: true, force: true });
  });

  it("resolves the configured root", () => {
    expect(getCoversRoot()).toBe(path.resolve(tempDir));
  });

  it("generates a valid-format key", () => {
    const key = generateCoverKey();
    expect(isValidCoverKey(key)).toBe(true);
    expect(key).toMatch(/\.webp$/);
  });

  it("rejects directory traversal in a storage key", () => {
    expect(isValidCoverKey("../../etc/passwd.webp")).toBe(false);
    expect(isValidCoverKey("..\\..\\windows\\system32.webp")).toBe(false);
  });

  it("rejects an absolute-path storage key", () => {
    expect(isValidCoverKey("/etc/passwd.webp")).toBe(false);
    expect(isValidCoverKey("C:\\Windows\\system32.webp")).toBe(false);
  });

  it("rejects a key with the wrong extension", () => {
    const uuidOnly = generateCoverKey().replace(/\.webp$/, "");
    expect(isValidCoverKey(`${uuidOnly}.exe`)).toBe(false);
    expect(isValidCoverKey(`${uuidOnly}.php`)).toBe(false);
    expect(isValidCoverKey(uuidOnly)).toBe(false);
  });

  it("rejects a key that is not a well-formed UUID", () => {
    expect(isValidCoverKey("not-a-uuid.webp")).toBe(false);
    expect(isValidCoverKey("'; DROP TABLE courses; --.webp")).toBe(false);
  });

  it("writes a file under a fresh, unique key and reads it back", async () => {
    const key = await writeCoverFile(Buffer.from("fake webp bytes"));
    expect(isValidCoverKey(key)).toBe(true);

    const readBack = await readCoverFile(key);
    expect(readBack?.toString()).toBe("fake webp bytes");
  });

  it("generates a different key for each upload, even with identical content", async () => {
    const keyA = await writeCoverFile(Buffer.from("identical content"));
    const keyB = await writeCoverFile(Buffer.from("identical content"));
    expect(keyA).not.toBe(keyB);

    const files = await readdir(tempDir);
    expect(files).toHaveLength(2);
  });

  it("returns null when reading a nonexistent key", async () => {
    const result = await readCoverFile(generateCoverKey());
    expect(result).toBeNull();
  });

  it("returns null (not an error) when reading an invalid key - never touches the filesystem with it", async () => {
    const result = await readCoverFile("../../etc/passwd.webp");
    expect(result).toBeNull();
  });

  it("deleteCoverFile is a safe no-op for an invalid or nonexistent key", async () => {
    await expect(deleteCoverFile("../../etc/passwd.webp")).resolves.toBeUndefined();
    await expect(deleteCoverFile(generateCoverKey())).resolves.toBeUndefined();
    await expect(deleteCoverFile(null)).resolves.toBeUndefined();
    await expect(deleteCoverFile(undefined)).resolves.toBeUndefined();
  });

  it("deleteCoverFile actually removes a real file", async () => {
    const key = await writeCoverFile(Buffer.from("to be deleted"));
    expect(await readCoverFile(key)).not.toBeNull();

    await deleteCoverFile(key);
    expect(await readCoverFile(key)).toBeNull();
  });

  it("a deletion failure is logged as a narrow, redacted projection - never the raw fs error object", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    // A well-formed but nonexistent key - unlink() throws ENOENT, whose
    // raw message includes the full resolved filesystem path. The log
    // call must survive this as a plain {name, message} object, not the
    // raw Node `ErrnoException` (which carries extra properties like
    // `errno`/`syscall`/`path` this project never deliberately reviewed
    // for safety before Day 7's independent review raised the concern).
    await deleteCoverFile(generateCoverKey());

    expect(consoleSpy).toHaveBeenCalledOnce();
    const loggedPayload = consoleSpy.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(Object.keys(loggedPayload).sort()).toEqual(["message", "name"]);
    expect(typeof loggedPayload.name).toBe("string");
  });

  it("in production, a deletion failure logs only the fixed name classification - never the message, even redacted", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await deleteCoverFile(generateCoverKey());

    expect(consoleSpy).toHaveBeenCalledOnce();
    const loggedPayload = consoleSpy.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(Object.keys(loggedPayload).sort()).toEqual(["name"]);

    vi.unstubAllEnvs();
  });
});
