# StudyNest — Day 1 QA Report

All commands below were actually run against this codebase (Node.js
v24.18.0, Windows). Output is condensed where noted but not fabricated.

## 1. Dependency installation

```
npm install
```

Result: **Pass.** Installs cleanly. `postinstall` runs `prisma generate`
automatically.

Known Windows-specific hiccup, documented for future developers: npm's
optional-dependency resolution occasionally fails to install the correct
platform-specific native binary for Vite's bundler (seen as either
`@rollup/rollup-win32-x64-msvc` or, after a Vite major-version bump,
`@rolldown/binding-win32-x64-msvc`) — a known npm bug
([npm/cli#4828](https://github.com/npm/cli/issues/4828)), not a project
misconfiguration. The same bug also causes lockfiles generated on
Windows to omit other platforms' optional-dependency entries entirely,
which is why CI (`.github/workflows/ci.yml`) uses `npm install` rather
than `npm ci` — `npm install` resolves fresh for the runner's platform
instead of requiring strict lockfile/package.json sync.

If a local `npm run test` fails with `Cannot find module
@rollup/rollup-<platform>` or `@rolldown/binding-<platform>`, install
the matching version directly, e.g.:

```
npm install @rolldown/binding-win32-x64-msvc@<version matching your installed rolldown> --no-save
```

## 2. Environment configuration

```
cp .env.example .env
```

Result: **Pass.** `.env.example` documents `DATABASE_URL` and `APP_URL`
as required today, `AUTH_SECRET` as reserved for Day 2.

## 3. Database migration on a fresh database

```
rm prisma/dev.db
npm run db:migrate:deploy
```

```
SQLite database dev.db created at file:./prisma/dev.db
1 migration found in prisma/migrations
Applying migration `20261219151932_init`
All migrations have been successfully applied.
```

Result: **Pass.**

## 4. Database seed execution

```
npm run db:seed
```

```
Seeding StudyNest…
Seed complete: {
  users: 8,
  instructors: 2,
  students: 6,
  courses: 6,
  lessons: 27,
  enrollments: 16
}
```

Result: **Pass.** Matches the brief's minimum targets (2 instructors, 6
students, 6 courses across 3 categories, 3–5 lessons/course, 10+
enrolments).

## 5. Repeatable seeding without duplicate records

Running `npm run db:seed` again immediately after:

```
Seeding StudyNest…
Seed complete: {
  users: 8,
  instructors: 2,
  students: 6,
  courses: 6,
  lessons: 27,
  enrollments: 16
}
```

Result: **Pass.** Identical counts — the seed is idempotent (upsert on
each model's unique key).

## 6. Database relationship integrity and constraint enforcement

Covered by `tests/integration/database-constraints.test.ts`, run against
a freshly-migrated, disposable SQLite file (not the dev database) via
Prisma Client:

| Check                                        | Result                                     |
| -------------------------------------------- | ------------------------------------------ |
| Course referencing a non-existent instructor | **Rejected** (foreign key)                 |
| Negative `priceCents`                        | **Rejected** (`CHECK`)                     |
| `progress` outside 0–100                     | **Rejected** (`CHECK`)                     |
| Duplicate `(studentId, courseId)` enrolment  | **Rejected** (unique constraint)           |
| Duplicate course `slug`                      | **Rejected** (unique constraint)           |
| Duplicate `(courseId, position)` lesson      | **Rejected** (unique constraint)           |
| Deleting an instructor who still has courses | **Rejected** (`RESTRICT`)                  |
| Deleting a course                            | Lessons and enrolments **cascade-deleted** |

All 8 cases pass — see `docs/DATABASE.md` for the reasoning behind each
constraint.

## 7. Course API response and sensitive-field exclusion

`tests/integration/course-service.test.ts` inserts a course with a
known instructor password hash, then asserts:

- The returned course is shaped as the documented `CourseSummary` DTO.
- `passwordHash` is not a property on the result.
- The literal hash string does not appear anywhere in the serialized
  response (`JSON.stringify` check), not just absent as a named field.
- Category and level filters narrow results correctly; a non-matching
  filter combination returns `[]`, not an error.

Result: **Pass** (3/3 tests).

Manually verified against the running app as well:

```
curl http://localhost:3000/api/courses
```

returns `title`, `slug`, `description`, `category`, `level`,
`priceCents`, `instructorName`, `lessonCount`, `createdAt` — no
`passwordHash`, no `instructorId`, no raw `User` object.

```
curl "http://localhost:3000/api/courses?category=NOPE"
```

returns `400 {"error":"Invalid category or level filter."}` rather than
a 500 or a silently-empty list.

## 8. Homepage database integration (live-write verification)

Per the brief, modified a course title directly in the database
(bypassing the application entirely), confirmed it appeared through both
the API and the rendered page, then restored it:

```
# Before
$ curl .../api/courses | jq '.courses[] | select(.slug=="modern-javascript-foundations") | .title'
"Modern JavaScript Foundations"

# Direct DB write (not through the app)
UPDATE courses SET title = 'Modern JavaScript: The Complete Picture' WHERE slug = 'modern-javascript-foundations';
-- Rows updated: 1

# After, via API
"Modern JavaScript: The Complete Picture"

# After, via the rendered homepage HTML
$ curl http://localhost:3000/ | grep -o "Modern JavaScript: The Complete Picture"
Modern JavaScript: The Complete Picture
$ curl http://localhost:3000/ | grep -o "Modern JavaScript Foundations"
(no output — old title correctly gone)

# Restored
UPDATE courses SET title = 'Modern JavaScript Foundations' WHERE slug = 'modern-javascript-foundations';
-- Rows restored: 1
```

Result: **Pass.** No build-time caching is masking live database state —
`next build` labels `/` as `ƒ (Dynamic)` (server-rendered on demand), not
`○ (Static)`.

## 9. Search and filtering

Category and level filters are implemented as real navigations
(`/?category=DESIGN&level=ADVANCED`), re-reading from the database on
every request. Covered by `tests/e2e/homepage.spec.ts` ("filters the
catalogue by category via a real navigation", "shows an empty state for
a filter combination with no matches") and
`tests/integration/course-service.test.ts`.

## 10. Mobile navigation, keyboard navigation, reduced motion

All covered by Playwright against the **production build**
(`next build && next start`), across two engines:

```
npx playwright test
```

```
Running 12 tests using 4 workers
  12 passed (26.4s)
```

| Test                                                  | Desktop Chrome | Mobile Safari (WebKit) |
| ----------------------------------------------------- | -------------- | ---------------------- |
| Renders seeded courses, zero console/page errors      | ✅             | ✅                     |
| Category filter navigates correctly                   | ✅             | ✅                     |
| Empty state for a non-matching filter combo           | ✅             | ✅                     |
| Mobile nav opens/closes via keyboard (Enter + button) | ✅             | ✅                     |
| No horizontal overflow at 375/768/1024/1440/1920px    | ✅             | ✅                     |
| Usable with `prefers-reduced-motion: reduce` emulated | ✅             | ✅                     |

## 11. Browser console errors / broken links / missing assets

The "renders seeded courses" test asserts the console/page error array
is empty on every run (desktop and mobile) — see above, both pass. No
broken internal links: the only internal hrefs are `/`,
`/?category=...`, `/?level=...`, and `#catalogue`, all exercised by the
test suite. The favicon (`/icon.svg`) and all brand assets load from
the same build with no external requests.

## 12. Linting, formatting, type checking

```
npm run lint
```

Result: **Pass**, 0 errors, 0 warnings.

```
npm run format:check
```

Result: **Pass** — "All matched files use Prettier code style!"

```
npm run typecheck
```

Result: **Pass**, 0 errors (TypeScript strict mode).

## 13. Automated tests

```
npm run test
```

```
Test Files  4 passed (4)
     Tests  20 passed (20)
```

```
npm run test:e2e
```

```
12 passed (26.4s)
```

## 14. Production build

```
npm run build
```

Result: **Pass.**

```
Route (app)
┌ ƒ /
├ ○ /_not-found
├ ƒ /api/courses
└ ○ /icon.svg
```

`/` and `/api/courses` are correctly dynamic (fresh database read per
request); `/icon.svg` and the 404 page are static, as expected.

## 15. Continuous integration (clean-room verification)

`.github/workflows/ci.yml` runs the full sequence above — install,
lint, format check, type generation + type check, migration, seed,
unit/integration tests, production build, and Playwright e2e tests
across Desktop Chrome and Mobile Safari — on a fresh `ubuntu-latest`
GitHub Actions runner with no local state, caches, or manual setup.

First push surfaced two real environment-dependent bugs that a
same-machine test can't: `npm ci` failed because the Windows-generated
lockfile omitted other platforms' optional native-binary entries (see
§1), and `tsc` failed on a fresh checkout because `.next/types/`
(Next.js's ambient `PageProps`/`LayoutProps` types) didn't exist yet.
Both were root-caused and fixed (`npm install` instead of `npm ci`;
an explicit `next typegen` step before type checking) rather than
worked around.

Result after the fixes: **Pass** — all steps green on
`ubuntu-latest`, run id `50510512592`.

## 16. Known limitations and accepted risk

- **`npm audit`**: one remaining **high**-severity advisory,
  [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
  (ReDoS in `effect`'s `Schema.TemplateLiteral` regex compiler).
  Dependency chain: `prisma` (devDependency, the CLI) →
  `@prisma/config` → `effect`. Re-verified after later dependency
  changes in this review:
  - `npm ls effect` shows it only under `prisma`, never under
    `@prisma/client` or `@prisma/adapter-better-sqlite3` (the two
    Prisma packages actually imported by application code).
  - `effect` is not in `dependencies` — `prisma` itself is a
    `devDependency`, used only for `generate`/`migrate`/`db:seed`.
  - Grepping the production build output (`.next/server`) for `effect`
    only turns up the Web Animations API's `Animation.effect` property
    (`.effect.setKeyframes`, `.effect.getComputedTiming`) used by the
    `motion` library — an unrelated, pre-existing browser API, not the
    `effect` npm package. No `TemplateLiteral`/`effect-ts` signatures
    appear in application code paths.
  - The vulnerable code path (compiling an attacker-controlled template
    literal schema) is only reachable from Prisma's own config-loading
    code at CLI invocation time, with a schema this project authors and
    controls — not from any request this application serves.
  - **No fix available** on the current stable Prisma line: `npm audit
fix --force` would downgrade to `prisma@6.12.0`, reverting the
    driver-adapter architecture `docs/ARCHITECTURE.md` §11 documents as
    a deliberate choice. Downgrading to remove a dev-tool-only, not
    network-reachable advisory would trade a real architectural
    regression for no actual risk reduction — not a proportionate fix.
    Two earlier **critical** vitest-chain advisories (`tinypool`,
    `@vitest/mocker`) were fixed by upgrading to Vitest 5.
- **No authentication yet.** By design — see `docs/ARCHITECTURE.md` §12
  for what's already in place for Day 2.

## 17. Hydration mismatch investigation (follow-up review)

A manual testing session reported a React hydration mismatch with a
diff containing `bis_skin_checked="1"`, `bis_register="..."`, and
`__processed_...="true"` attributes, alongside course price
differences. Investigated as follows:

1. **Reproduced in a clean Playwright Chromium context** (no
   extensions — Playwright's default `chromium.launch()` loads none)
   against both the dev server and the production build
   (`next build && next start`), with console/page-error listeners
   attached from page load. Result: **zero console messages, zero
   page errors**, repeated across 3 separate runs, the homepage, a
   filtered route (`/?category=DESIGN`), and an iPhone 13 viewport
   emulation.
2. **Checked currency-formatting determinism.** `formatPriceCents`
   (`src/lib/money.ts`) calls `Intl.NumberFormat("en-US", ...)` with
   an explicit, hard-coded locale — not the host's default locale —
   so server and client always compute the identical string
   regardless of OS/browser locale settings. Rendered prices were
   verified identical and correct across every run
   (`$49.00, $59.00, $39.00, $69.00, $54.00, $64.00`, matching the
   seeded `priceCents` values exactly).
3. **Searched for other non-determinism.** Grepped `src/` for
   `Math.random`, `new Date()`, `Date.now()`, and `toLocaleString` —
   none found outside test files. No invalid HTML nesting was
   introduced by this review (component structure unchanged).
4. **Checked for the literal injected attributes.** Grepped full page
   HTML for `bis_skin_checked`, `bis_register`, `__processed_` after
   render — **not present** in any clean-context run.

**Conclusion: the reported mismatch was exclusively caused by a
browser extension** (the `bis_skin_checked`/`bis_register` and
`__processed_...="true"` attribute patterns are widely-documented
signatures of security/ad-blocking browser extensions that mutate the
live DOM between server-rendered HTML and React's hydration pass — not
anything this application's code writes or could write). This is not
an application defect. Per the review brief's explicit instruction not
to paper over extension interference, **no code was changed** for this
finding — no `suppressHydrationWarning`, no disabling of
server-side rendering, no defensive rewrites of already-deterministic
code. The existing Playwright assertion that the console/page-error
array is empty on every run (`tests/e2e/homepage.spec.ts`, "renders
seeded courses from the database") already serves as a standing
regression check: a genuine hydration mismatch would surface there as
a non-empty error array, in a real browser, on every CI run.

**To work around it locally:** test in an incognito/guest browser
window, or temporarily disable browser extensions, when manually
QA-ing against `localhost:3000`.

## 18. Final regression cycle (follow-up review)

Re-ran the complete verification sequence after the Phase 1–2
corrections (README/PowerShell instructions, audit re-verification,
`vitest.config.mts` rename to resolve a benign CJS/ESM config-loader
warning — see below):

| Check                                              | Result                                    |
| -------------------------------------------------- | ----------------------------------------- |
| ESLint                                             | **Pass** — 0 errors, 0 warnings           |
| Prettier                                           | **Pass**                                  |
| `tsc --noEmit` (after `next typegen`)              | **Pass**                                  |
| Vitest (unit + integration)                        | **Pass** — 20/20                          |
| Fresh migration + seed (×2, idempotency)           | **Pass** — identical counts               |
| Production build                                   | **Pass** — `/` and `/api/courses` dynamic |
| Playwright e2e (Desktop Chrome + Mobile Safari)    | **Pass** — 12/12                          |
| `GET /api/courses` — no `passwordHash` in response | **Pass**                                  |
| Category filter (`?category=DATA_SCIENCE`)         | **Pass** — correct 2-course subset        |
| **Clean-room clone verification**                  | **Pass** — see below                      |

**Clean-room verification:** cloned `https://github.com/Tilal7/studynest`
fresh into an isolated directory (no shared `node_modules`, `.env`, or
`dev.db`) and followed the README's documented commands exactly:
`npm install` → `cp .env.example .env` → `npm run db:migrate:deploy` →
`npm run db:seed` → `npm run build` → `npm run start`. Migration
applied cleanly, seed produced the same 8/6/27/16 counts, the
production build succeeded, and `curl localhost:3000/api/courses`
returned all 6 seeded courses with the correct instructor names. The
clone was deleted after verification.

**Change note:** `vitest.config.ts` was renamed to `vitest.config.mts`
to resolve a Vite warning about loading ESM syntax as CommonJS — a
one-line, non-functional rename (no dependency changes, no behavior
change), not a response to any test failure.

No previously-passing test was removed, weakened, or had its
assertions loosened during this review.
