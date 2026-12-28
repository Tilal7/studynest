# Developing StudyNest

Conventions and workflow for anyone working on this codebase. This file
is tool-independent — it documents the project, not any particular
editor or AI assistant.

## Prerequisites

- Node.js 24.x (the version this project was built and tested against;
  see `package.json` engines if that field is present, otherwise match
  the major version here).
- No external database, Docker, or account signup required — SQLite is
  a local file.

## Getting started

```bash
# bash (macOS/Linux/Git Bash)
npm install
cp .env.example .env
npm run db:migrate:deploy
npm run db:seed
npm run dev
```

```powershell
# PowerShell (Windows)
npm install
Copy-Item .env.example .env
npm run db:migrate:deploy
npm run db:seed
npm run dev
```

`npm install` also runs `prisma generate` automatically via the
`postinstall` script.

## Project conventions

- **Server-only database access.** Only files under `src/server/` and
  `src/lib/prisma.ts` import `@prisma/client` or touch the database.
  Components and route handlers call `src/server/services/*`, never
  `src/server/repositories/*` directly, and never Prisma directly.
- **One service function, multiple callers.** When a page and an API
  route need the same data, both call the same service function rather
  than the page fetching its own API route over HTTP. If you add a new
  read path, check whether an existing service function already covers
  it before writing a new query.
- **DTOs, not raw Prisma results.** Service functions map Prisma's
  result shape to an explicit type in `src/types/` before returning it.
  This is where sensitive fields (like `passwordHash`) get left out —
  by never selecting them, not by filtering them after the fact.
- **Validate at the boundary.** Use Zod (see `src/lib/courses/schemas.ts`
  for the pattern) to validate anything that crosses from outside the
  server into application code — form input, request bodies. Internal
  function calls between your own modules don't need re-validation.
- **Query-string state gets a strict/lenient parser pair, not a single
  schema.** `src/lib/course-filters.ts` is the pattern: one shared set
  of constants/case-insensitive matching helpers, then
  `parseApiCourseDiscoveryQuery` (rejects malformed input with a 400 —
  for `GET /api/courses`) and `normalizeBrowserCourseDiscoveryQuery`
  (always recovers to a safe default — for the server-rendered
  catalogue page) built on top of them. An API route can afford to
  reject a malformed request; a page render generally can't afford an
  unhandled error page just because someone hand-edited the URL. Don't
  use `parseInt` alone for a query-string number — it accepts
  partially-invalid strings like `"2abc"`; see
  `parseStrictPageNumber`'s regex-first approach.
- **Money is integer cents.** Never introduce a `Float`/`Double` for a
  price. See `docs/DATABASE.md` for the reasoning.
- **Client components stay small and leaf-level.** `"use client"` is
  reserved for things that genuinely need the browser: motion, local
  interactive state (the mobile nav toggle), event handlers. Page-level
  composition and data fetching stay in Server Components.
- **Motion respects `prefers-reduced-motion`.** The root layout wraps
  the app in `MotionConfig reducedMotion="user"`
  (`src/components/motion/motion-provider.tsx`), which already disables
  transform animations for users who've asked for reduced motion. The
  hero illustration additionally checks `useReducedMotion()` directly
  because it has a continuous loop that's worth freezing explicitly
  rather than relying on the default. New looping/continuous animations
  should follow that explicit pattern; simple one-shot entrance
  animations (like `Reveal`) can rely on the provider.
- **No hard-coded course data in components.** If you're tempted to add
  a fallback array of fake courses "just in case" the database call
  fails, don't — render an explicit error or empty state instead (see
  `docs/ARCHITECTURE.md` §9).
- **Every protected page checks its own authorization.** Call
  `requireUser()`/`requireRole()` (`src/server/auth/current-user.ts`)
  directly inside the page component — don't rely on a shared layout or
  on `proxy.ts` to be the only check. See `docs/AUTH.md` §10 for why.
- **Ownership-scoped service functions take the user id as a required
  parameter**, sourced only from the verified session — never a route
  param, query string, or form field. `getEnrollmentsForStudent` and
  `getCoursesForInstructor` are the pattern to follow for any new
  "this user's own X" query.
- **bcrypt is always async** (`hash`/`compare`, never
  `hashSync`/`compareSync`) on any request path — see `docs/AUTH.md` §4
  for why a sync call would stall the whole server process.
- **One shared `normalizeEmail()`.** Every place that compares or
  stores an email — registration, login, login-attempt tracking, the
  seed script — imports the same function from
  `src/lib/auth/normalize-email.ts`. Don't reimplement
  `.trim().toLowerCase()` locally; three slightly-different
  implementations is how a lockout or uniqueness check silently stops
  matching.
- **REST routes and Server Actions call the same service — never
  duplicate business logic between them.** Day 3's course/lesson Route
  Handlers and the instructor dashboard's Server Actions both call
  `src/server/services/course-service.ts` /
  `lesson-service.ts` directly; neither re-implements validation or
  authorization, and the dashboard's Server Actions never fetch their
  own REST API over HTTP.
- **Ownership-scoped writes are atomic, not check-then-write.** A
  course/lesson update or delete is scoped by the resource id _and_ the
  owning instructor id (or bypassed for admins) in the same
  `updateMany`/`deleteMany` call — see `docs/DATABASE.md` and
  `src/server/repositories/course-repository.ts`. Don't add a new
  mutation that reads a resource, checks ownership, and then writes it
  by a bare id alone.
- **Prefer reliable, keyboard-operable controls over a new interaction
  library.** Lesson reordering uses Move Up/Down buttons, not
  drag-and-drop — don't add a DnD dependency for ordering UI unless
  there's a genuine product requirement a button pair can't satisfy.
- **Don't trust a Prisma error's `meta` shape across drivers.** The
  better-sqlite3 adapter reports a unique-constraint violation's
  colliding field at a different `meta` path than the library/Postgres
  engines do (`error.meta.driverAdapterError.cause.constraint.fields`,
  not `error.meta.target`) — verify empirically against the actual
  adapter in use before branching on `error.meta` shape, as
  `course-service.ts`'s slug-retry logic does.
- **Media processing stays server-only and Node-runtime-only.**
  `src/server/media/` (`image-processing.ts`, `cover-storage.ts`) is
  never imported from a Client Component, and every route that touches
  it declares `export const runtime = "nodejs"` explicitly - `sharp`
  and filesystem access are both incompatible with the Edge runtime.
- **An admin-specific action must re-check the role itself, even when
  the underlying service already tolerates a broader actor.**
  `setCoursePublication`/`deleteCourse` already permit an owning
  instructor via `assertCanManageCourse`'s ownership fallback; the
  admin-only action wrappers in
  `src/app/(site)/admin/courses/actions.ts` call
  `requireRole(Role.ADMIN)` explicitly anyway, so that fallback can
  never let a non-admin reach the admin action surface just by owning
  the resource named in the request.
- **A client-side pre-check is a usability improvement, never the
  security boundary, and must not be stricter than what real browsers
  actually produce.** `CourseCoverUpload`'s file-type check treats an
  empty `file.type` as "ask the server" (falling back to the filename
  extension) rather than an immediate rejection - found because WebKit
  does not reliably populate `type` for a `.webp` `File` set
  programmatically, which falsely blocked a genuinely valid upload
  before this was fixed. Verify a client-side guard against a real
  cross-browser Playwright run before trusting it, not just Chromium.

## Design system

See `docs/DESIGN_SYSTEM.md` for color tokens (including which
combinations are and aren't accessible for text), typography, and the
rules behind the category-specific card treatments.

## Testing

```bash
npm run lint          # ESLint
npm run format:check  # Prettier (use `npm run format` to fix)
npm run typecheck     # tsc --noEmit
npm run test          # Vitest: unit + integration
npm run test:e2e      # Playwright: browser acceptance tests
npm run build          # production build
npm run audit-submission -- [dir]  # Day 4: scan for forbidden files / suspected secrets
```

- Unit tests (`tests/unit/`) cover pure functions — no database.
- Integration tests (`tests/integration/`) run against a real, temporary
  SQLite database (not mocks) and specifically exercise the constraint
  violations documented in `docs/DATABASE.md` (duplicate enrolment,
  invalid progress, etc.) to prove they're actually enforced, not just
  described.
- E2E tests (`tests/e2e/`) drive a real browser against the dev build.
  Playwright is bounded to 4 workers (`playwright.config.ts`) because
  registration/login perform real, deliberately-not-weakened async
  bcrypt work — uncapped concurrency against the single server process
  under test queues badly enough to read as flaky timeouts. Each auth
  e2e test registers its own uniquely-emailed account rather than
  sharing a login, since the Desktop Chrome and Mobile Safari projects
  run in parallel against the same database.
- **Time-dependent logic takes an explicit, injectable `now: Date`
  parameter** (default `new Date()`) rather than calling `new Date()`
  internally — see `src/server/repositories/login-attempt-repository.ts`
  and its tests for the pattern. This is how the 15-minute lockout
  expiry is tested without an actual 15-minute wait.

New business logic should come with a unit or integration test in the
same pull request, not as a follow-up. See `docs/AUTH.md` for the full
authentication design and the security properties each test verifies.

## Database workflow

```bash
npm run db:migrate        # create + apply a new migration (dev)
npm run db:migrate:deploy # apply existing migrations only (CI / prod-like)
npm run db:seed           # idempotent seed — safe to re-run
npm run db:studio         # Prisma Studio GUI
npm run db:reset          # drop, re-migrate, re-seed (local dev only)
```

When you change `prisma/schema.prisma`, if the new constraint needs a
`CHECK` clause SQLite can express but Prisma's schema language can't
generate (see `docs/DATABASE.md` "Known ORM / database limitations"),
generate the migration with `--create-only`, hand-edit the SQL file to
add the constraint, then apply it — don't apply an uncons­trained
migration and plan to "add it later."

`npm run db:seed` additionally backfills synthetic
`LessonCompletion` rows for the fictional seeded enrolments, exactly
once per enrolment ever, via a persistent `SeedFixtureInit` marker —
see `docs/DATABASE.md` "Day 4: legacy progress migration" before
changing anything in `prisma/seed.ts`'s completion-backfill logic; a
naive "zero completions" check there would silently restore progress
a student (or a reviewer) deliberately cleared.

It also installs one approved sample cover image (from
`prisma/fixtures/course-covers/`) onto four specific seed courses, but
only the moment each is first created — see `docs/UPLOADS.md` "Sample
fixtures and seed initialisation" before changing the `coverFixture`
backfill logic; the same "never re-apply to an existing row" rule
applies.

```bash
node scripts/generate-cover-fixtures.mjs   # regenerate the four sample cover images (rarely needed)
npx tsx scripts/verify-cover-fixtures.mjs  # confirm they pass the real upload-validation pipeline
```

## Commit conventions

[Conventional Commits](https://www.conventionalcommits.org/): `feat:`,
`fix:`, `docs:`, `test:`, `chore:`, `ci:`, etc. Keep each commit focused
on one milestone; prefer several small, reviewable commits over one
large one.
