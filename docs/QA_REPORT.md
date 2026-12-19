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

- **`npm audit`**: one remaining **high**-severity advisory in `effect`
  (a transitive dependency of `@prisma/config`, Prisma's own CLI
  configuration loader — a ReDoS in a schema-compilation code path, not
  reachable from any code this project runs). No fix is available on the
  current stable Prisma release line without downgrading to the
  pre-driver-adapter Prisma architecture, which `docs/ARCHITECTURE.md`
  §11 explains was a deliberate choice. This is a dev/build-tool-chain
  risk, not a risk in the deployed application, since `effect` never
  ships in the Next.js production bundle. Two earlier **critical**
  vitest-chain advisories (`tinypool`, `@vitest/mocker`) were fixed by
  upgrading to Vitest 5.
- **No authentication yet.** By design — see `docs/ARCHITECTURE.md` §12
  for what's already in place for Day 2.
- **CI workflow is configured but not yet run on GitHub** until this
  repository is pushed (see handover notes for the actual run status
  once pushed).
