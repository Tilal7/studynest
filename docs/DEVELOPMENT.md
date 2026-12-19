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
- **Validate at the boundary.** Use Zod (see `src/lib/course-filters.ts`
  for the pattern) to validate anything that crosses from outside the
  server into application code — query parameters, form input, request
  bodies. Internal function calls between your own modules don't need
  re-validation.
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
```

- Unit tests (`tests/unit/`) cover pure functions — no database.
- Integration tests (`tests/integration/`) run against a real, temporary
  SQLite database (not mocks) and specifically exercise the constraint
  violations documented in `docs/DATABASE.md` (duplicate enrolment,
  invalid progress, etc.) to prove they're actually enforced, not just
  described.
- E2E tests (`tests/e2e/`) drive a real browser against the dev build.

New business logic should come with a unit or integration test in the
same pull request, not as a follow-up.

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

## Commit conventions

[Conventional Commits](https://www.conventionalcommits.org/): `feat:`,
`fix:`, `docs:`, `test:`, `chore:`, `ci:`, etc. Keep each commit focused
on one milestone; prefer several small, reviewable commits over one
large one.
