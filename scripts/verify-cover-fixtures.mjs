#!/usr/bin/env node
/** Verifies every prisma/fixtures/course-covers/*.webp passes the real upload validation pipeline. Run via `npx tsx scripts/verify-cover-fixtures.mjs`. */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { processUploadedCoverImage } from "../src/server/media/image-processing.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(__dirname, "..", "prisma", "fixtures", "course-covers");

async function main() {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".webp"));
  if (files.length === 0) throw new Error("No fixture files found.");

  for (const file of files) {
    const buffer = await readFile(path.join(dir, file));
    const result = await processUploadedCoverImage(buffer);
    console.log(
      `${file}: OK - ${buffer.length} bytes in, ${result.width}x${result.height} out`,
    );
  }
}

main().catch((error) => {
  console.error("FAILED:", error.message);
  process.exitCode = 1;
});
