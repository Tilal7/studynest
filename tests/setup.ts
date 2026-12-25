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
