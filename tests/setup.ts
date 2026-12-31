import "dotenv/config";
import { randomBytes } from "node:crypto";

// Session-token hashing (src/lib/auth/session-token.ts) requires
// AUTH_SECRET. Local dev picks it up from .env via the import above;
// CI generates its own ephemeral value (see .github/workflows/ci.yml)
// before any test step runs. This fallback keeps `npm test` runnable
// without either of those - a freshly generated random value each run,
// never a hardcoded literal, since a literal checked into the repo is
// exactly the kind of "test secret" the Day 3 review flagged. Every
// test file in this worker process shares this one value (set once,
// here, before any test runs), which is all that's required - no test
// depends on a *specific* AUTH_SECRET, only on every session created
// and validated within this run using the same one. Subprocesses
// spawned via `execSync` (e.g. the real seed script, in the seed
// integration tests) inherit it through `env: { ...process.env }`.
process.env.AUTH_SECRET ??= randomBytes(32).toString("hex");

// Day 7 test-isolation hardening. `dotenv/config` above may have just
// loaded the developer's real local `.env` - including its real
// `DATABASE_URL` (prisma/dev.db) and any configured `COURSE_COVERS_DIR`.
// `src/lib/prisma.ts` constructs its shared client EAGERLY at module
// import time and caches it on `globalThis`, so a test file that
// statically imports anything touching that singleton BEFORE setting
// its own isolated `DATABASE_URL` (the existing convention is a dynamic
// `await import(...)` done only after `process.env.DATABASE_URL` is
// overridden - see tests/integration/helpers/test-db.ts) would silently
// bind that singleton to the real development database for the rest of
// the test file's run, not just fail to find data.
//
// Unconditionally overwriting both values here - never `??=` - means any
// test file with that ordering mistake fails loudly (ENOENT / "unable to
// open database file") instead of silently touching real data: the
// sentinel paths point at a directory that is never created by this
// setup file, only by each test's own isolated fixture helpers. A test
// that correctly sets its own `DATABASE_URL`/`COURSE_COVERS_DIR` before
// its first real use simply overwrites these sentinels, same as before.
process.env.DATABASE_URL =
  "file:./.vitest-tmp/__no_isolated_database_configured_for_this_test_file__.db";
process.env.COURSE_COVERS_DIR =
  "./.vitest-tmp/__no_isolated_uploads_dir_configured_for_this_test_file__";
