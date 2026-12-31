#!/usr/bin/env node
/**
 * Cross-platform submission audit for a StudyNest repo checkout or an
 * extracted submission ZIP. Scans the target directory for:
 *
 *   1. Forbidden files/directories that must never be submitted - real
 *      env files, SQLite databases, node_modules, build output, git
 *      history, browser auth storage state, previous archives,
 *      unauthorised runtime course-cover uploads, and private
 *      agent-tooling files (session checkpoints, instructions).
 *   2. Content patterns that look like a real secret - private key
 *      blocks, cloud-provider key formats, generic high-entropy
 *      SECRET/TOKEN/KEY-ish assignments - reporting only the file:line
 *      LOCATION and the matched pattern's NAME, never the matched value.
 *
 * This is a heuristic, filename/pattern-based scan, not a guarantee of
 * comprehensive secret detection (the printed summary says so
 * explicitly, every run) - see docs/QA_REPORT.md "Security audit" for
 * how this script's output is used alongside manual review, not instead
 * of it.
 *
 * Usage:
 *   node scripts/audit-submission.mjs [targetDir]
 *   npm run audit-submission -- [targetDir]
 *
 * targetDir defaults to the current working directory. Point it at an
 * extracted ZIP's root to audit the actual submission contents, not
 * just the tracked repo.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const targetDir = path.resolve(process.argv[2] ?? ".");

// Directories never descended into: either irrelevant and huge
// (node_modules), or "this directory existing at all" IS the finding
// (.git, .next, .claude). Reported once per occurrence, never walked.
const FORBIDDEN_DIR_NAMES = new Set([
  "node_modules",
  ".git",
  ".next",
  "out",
  "build",
  ".claude",
  ".cursor",
  "playwright-report",
  "test-results",
  "blob-report",
  ".vitest-tmp",
  "coverage",
  // Day 6: the gitignored runtime course-cover upload directory
  // (`/uploads/`, see .gitignore and docs/UPLOADS.md). Approved sample
  // cover images are tracked separately under
  // `prisma/fixtures/course-covers/` and are intentionally NOT in this
  // list - that directory is a legitimate, reviewed part of the
  // submission, not a forbidden runtime artefact.
  "uploads",
]);

const FORBIDDEN_FILE_PATTERNS = [
  { test: (name) => name === ".env", label: "real .env file" },
  {
    test: (name) => /^\.env\.[^.]+$/.test(name) && name !== ".env.example",
    label: "real .env.* file",
  },
  {
    test: (name) =>
      name.endsWith(".db") ||
      name.endsWith(".db-journal") ||
      name.endsWith(".sqlite") ||
      name.endsWith(".sqlite3"),
    label: "SQLite database file",
  },
  {
    test: (name) => /storage-?state.*\.json$/i.test(name),
    label: "browser auth storage state",
  },
  {
    test: (name) => name === "SESSION_STATE.md" || /\.session\.md$/.test(name),
    label: "private session/recovery checkpoint",
  },
  {
    test: (name) => name === "CLAUDE.md" || name === "AGENTS.md",
    label: "private agent instructions",
  },
  {
    test: (name) => /^studynest-day-\d+\.zip$/.test(name),
    label: "previous submission archive",
  },
  {
    test: (name) => name.endsWith(".pem") || name.endsWith(".key"),
    label: "private key file",
  },
];

// Known fictional/placeholder values this project intentionally ships
// (documented demo credentials, publicly committed non-functional
// placeholders) - a content-pattern match containing one of these is
// reported as allowlisted, not as a finding. Never add a REAL secret
// here to silence a true finding.
const ALLOWLISTED_VALUES = [
  "StudyNest123!",
  "StudyNestAdmin123!",
  "replace-with-a-secure-random-secret",
  // tests/unit/redact.test.ts exercises redactSensitiveText's own
  // secret-SHAPE detection rules (src/lib/security/redact.ts) - doing
  // so requires fixtures that genuinely match those shapes, which this
  // same content-pattern scan (by design) also flags. Neither is a real
  // credential: the PEM block is a truncated, non-functional stub, and
  // AKIAIOSFODNN7EXAMPLE is AWS's own publicly documented example key
  // (ends in "EXAMPLE" for exactly this reason - AWS ships it in their
  // own docs as a non-functional placeholder).
  "-----BEGIN RSA PRIVATE KEY-----",
  "AKIAIOSFODNN7EXAMPLE",
];

const CONTENT_PATTERNS = [
  {
    name: "PEM private key block",
    regex: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  },
  { name: "AWS access key id", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "GitHub token", regex: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  {
    name: "generic high-entropy secret/token/key assignment",
    regex:
      /\b(api[_-]?key|access[_-]?token|auth[_-]?secret|secret[_-]?key|private[_-]?key)\s*[:=]\s*["'][A-Za-z0-9/+_=-]{20,}["']/i,
  },
];

// Only text-ish source/config files are scanned for content patterns -
// binary assets can't hold a readable secret, and skipping them avoids
// slow, meaningless "matches" inside binary data.
const TEXT_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".md",
  ".yml",
  ".yaml",
  ".txt",
  ".prisma",
  ".css",
]);

// `path.extname(".env")` returns `""`, not `".env"` - Node treats a
// leading-dot-only name as having no extension. Without this explicit
// check, every real `.env`/`.env.local`/etc file - exactly the file
// most likely to hold a genuine secret - would silently skip content
// scanning entirely and fall back to being caught by filename alone.
function isScannableTextFile(name) {
  if (name === ".env" || name.startsWith(".env.")) return true;
  return TEXT_EXTENSIONS.has(path.extname(name));
}

let scannedFileCount = 0;
let allowlistedCount = 0;
const forbiddenFindings = [];
const secretFindings = [];

function walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relativePath = path.relative(targetDir, fullPath) || entry.name;

    if (entry.isDirectory()) {
      if (FORBIDDEN_DIR_NAMES.has(entry.name)) {
        forbiddenFindings.push({
          path: relativePath,
          label: `forbidden directory (${entry.name})`,
        });
        continue;
      }
      walk(fullPath);
      continue;
    }

    if (!entry.isFile()) continue;

    for (const pattern of FORBIDDEN_FILE_PATTERNS) {
      if (pattern.test(entry.name)) {
        forbiddenFindings.push({ path: relativePath, label: pattern.label });
      }
    }

    scannedFileCount++;

    if (!isScannableTextFile(entry.name)) continue;

    let contents;
    try {
      contents = readFileSync(fullPath, "utf8");
    } catch {
      continue;
    }

    contents.split("\n").forEach((line, index) => {
      for (const pattern of CONTENT_PATTERNS) {
        const match = pattern.regex.exec(line);
        if (!match) continue;

        const matchedText = match[0];
        if (ALLOWLISTED_VALUES.some((value) => matchedText.includes(value))) {
          allowlistedCount++;
          continue;
        }
        secretFindings.push({
          path: relativePath,
          line: index + 1,
          pattern: pattern.name,
        });
      }
    });
  }
}

walk(targetDir);

console.log("StudyNest submission audit");
console.log(`Target: ${targetDir}`);
console.log(`Files scanned for content patterns: ${scannedFileCount}`);
console.log(`Allowlisted fictional/placeholder matches skipped: ${allowlistedCount}`);
console.log("");

if (forbiddenFindings.length === 0) {
  console.log("Forbidden files/directories: none found.");
} else {
  console.log(`Forbidden files/directories: ${forbiddenFindings.length} found.`);
  for (const finding of forbiddenFindings) {
    console.log(`  - ${finding.path}  [${finding.label}]`);
  }
}
console.log("");

if (secretFindings.length === 0) {
  console.log("Suspected secret patterns: none found.");
} else {
  console.log(
    `Suspected secret patterns: ${secretFindings.length} found (location only - matched values are never printed).`,
  );
  for (const finding of secretFindings) {
    console.log(`  - ${finding.path}:${finding.line}  [${finding.pattern}]`);
  }
}
console.log("");
console.log(
  "This is a heuristic filename/pattern scan, not a guarantee of comprehensive secret " +
    "detection. A clean result means nothing matched these specific checks - it does not " +
    "certify the complete absence of every possible credential or sensitive value.",
);

process.exitCode = forbiddenFindings.length > 0 || secretFindings.length > 0 ? 1 : 0;
