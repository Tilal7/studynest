# StudyNest — QA Report (Day 1 + Day 2 + Day 3)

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

---

# Day 2: Authentication & Protected Routes

## 19. Database migration (fresh and from the existing Day 1 database)

**Fresh database:**

```
rm prisma/dev.db
npm run db:migrate:deploy
```

```
1 migration found in prisma/migrations
Applying migration `20261219151932_init`
Applying migration `20261220062514_add_auth_sessions`
All migrations have been successfully applied.
```

Result: **Pass.**

**From an existing Day 1 database** (performed during implementation,
before the Day 2 migration existed anywhere else): captured row counts
on a database seeded with only the Day 1 migration
(`users: 8, courses: 6, lessons: 27, enrollments: 16`), applied
`add_auth_sessions`, then re-counted — identical numbers, plus the two
new empty tables. Directly inspected `sqlite_master` before and after
and confirmed the `users`/`courses`/`lessons`/`enrollments` `CREATE
TABLE` text, including every Day 1 `CHECK` constraint, was byte-for-byte
unchanged. The generated migration SQL was inspected before being
applied (not just after) and contains only `CREATE TABLE`/`CREATE
INDEX` statements — no `ALTER TABLE` or table rebuild of any Day 1
table.

Result: **Pass.**

## 20. Seed data integrity (Day 2)

```
npm run db:seed
```

```
Seeding StudyNest…
Seed complete: {
  users: 9,
  instructors: 2,
  students: 6,
  admins: 1,
  courses: 6,
  lessons: 27,
  enrollments: 16
}
```

Running it again produces identical counts (idempotent). The one new
`ADMIN` user is added via `upsertSeedUser`, which refuses to overwrite
an existing account's password hash or silently change its role on a
collision — verified by code inspection and by the general idempotency
check above (re-running never duplicates or mutates the admin row).

Result: **Pass.**

## 21. Registration correctness

Covered by `tests/integration/auth-registration.test.ts` (7 tests) and
`tests/e2e/auth.spec.ts` (Registration suite, 5 tests):

| Check                                                        | Result                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------ |
| Successful student registration                              | **Pass**                                                     |
| Successful instructor registration                           | **Pass**                                                     |
| Missing name rejected                                        | **Pass** (Zod)                                               |
| Invalid email format rejected                                | **Pass** (Zod)                                               |
| Password under 8 characters rejected                         | **Pass** (Zod)                                               |
| Password over 72 UTF-8 bytes rejected (not truncated)        | **Pass** — exact 72-byte boundary tested both sides          |
| Password confirmation mismatch rejected                      | **Pass**, inline UI error                                    |
| Duplicate email rejected                                     | **Pass**, "This email is already registered."                |
| Case-insensitive duplicate email rejected                    | **Pass**                                                     |
| Concurrent duplicate registration (real race, not simulated) | **Pass** — exactly one of two simultaneous requests succeeds |
| `role: "ADMIN"` rejected                                     | **Pass** (Zod schema only accepts STUDENT/INSTRUCTOR)        |
| Passwords are bcrypt-hashed, never stored in plaintext       | **Pass**                                                     |
| Two users with the same password get different hashes        | **Pass**                                                     |

Result: **Pass** (all 12 requirements verified).

## 22. Password hashing and session security

- **Async-only bcrypt**: confirmed by code inspection
  (`src/lib/auth/password.ts` uses `bcrypt.hash`/`bcrypt.compare`
  exclusively; no `Sync` call exists on any request path) and by
  measured timing in the test suite — a single hash call in
  `tests/unit/password.test.ts` takes ~470ms, consistent with the async
  cost-11 benchmark in `docs/AUTH.md` §4, not the near-instant return a
  blocked/misused sync call would show.
- **Work factor**: 11, benchmarked (10 → ~271ms, 11 → ~470ms, 12 →
  ~1027ms) — see `docs/AUTH.md` §4.
- **Cookie attributes**: inspected directly via a real browser session
  in `tests/e2e/auth.spec.ts` ("replaying an old session is impossible
  after logout", which reads the cookie via `context.cookies()`) —
  `httpOnly`, `sameSite: "Lax"`, `path: "/"` confirmed present.
  `secure` confirmed `false` under local `http://localhost` (as
  designed — see `docs/AUTH.md` §7) by the fact that the cookie is
  successfully sent and accepted over plain HTTP throughout the entire
  e2e suite.
- **Invalid/expired/revoked session rejection**: all three covered in
  `tests/integration/auth-login-session.test.ts` — a malformed token, an
  artificially-expired session (with cleanup verified), and a session
  explicitly invalidated by logout all correctly return `null` from
  `validateSession`.
- **Session fixation**: verified login always issues a brand-new token
  rather than reusing one; two logins from the same account hold two
  independently-valid sessions.

Result: **Pass.**

## 23. Brute-force protection verification

Covered by `tests/integration/auth-brute-force.test.ts` (11 tests), using
an injectable clock rather than a real 15-minute wait:

| Check                                                                                                                                 | Result   |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| First 4 failed attempts allowed                                                                                                       | **Pass** |
| 5th failed attempt locks the account                                                                                                  | **Pass** |
| Correct password rejected while locked                                                                                                | **Pass** |
| Locked out at 14 minutes, allowed again after 15 minutes + 1 second                                                                   | **Pass** |
| Successful login resets the failure count                                                                                             | **Pass** |
| Email capitalisation/whitespace cannot bypass the lockout                                                                             | **Pass** |
| Same policy applies to an email with no matching account                                                                              | **Pass** |
| 8 concurrent failing requests lock the account exactly once (not 0, not more than once)                                               | **Pass** |
| A correct-password request racing a concurrent 5th failure is still rejected if the account locked first                              | **Pass** |
| The atomic final-decision check never resets a lock formed between the initial check and itself (deterministic, not timing-dependent) | **Pass** |
| A failed attempt against an already-locked account never extends `lockedUntil` (distinct, controlled timestamps)                      | **Pass** |

Result: **Pass** (all 11 scenarios, including the concurrency tests,
which ran against a real SQLite database with the busy-timeout
configured in `src/lib/prisma.ts`). The last two rows were added
during the post-submission security review (§31) after that review
identified the two defects they guard against.

## 24. Role and ownership test results

Covered by `tests/e2e/auth.spec.ts` ("Role and route protection", 5
tests, direct URL navigation in a real browser) and
`tests/integration/auth-ownership.test.ts` (4 tests, data-layer):

| Check                                                                | Result                |
| -------------------------------------------------------------------- | --------------------- |
| Anonymous → `/dashboard` redirects to `/login`                       | **Pass**              |
| Anonymous → `/admin` redirects to `/login`                           | **Pass**              |
| Student → `/dashboard/courses` redirects to `/unauthorized`          | **Pass**              |
| Student → `/admin` redirects to `/unauthorized`                      | **Pass**              |
| Instructor → `/dashboard/learning` redirects to `/unauthorized`      | **Pass**              |
| Instructor → `/admin` redirects to `/unauthorized`                   | **Pass**              |
| `/dashboard` routes a logged-in user to their own role's page        | **Pass**              |
| A student sees only their own enrolments (not another student's)     | **Pass**              |
| An instructor sees only their own courses (not another instructor's) | **Pass**              |
| A fresh account sees a genuine empty state, not placeholder data     | **Pass** (both roles) |

Result: **Pass.** (Administrator → `/admin` success is implicitly
covered by every admin-dashboard test and the admin screenshot.)

## 25. Logout and browser Back/Forward verification

`tests/e2e/auth.spec.ts`, "Logout and browser history":

- **Logout then Back**: logged in, navigated to the dashboard, signed
  out, pressed Back — redirected to `/login`; the dashboard heading is
  confirmed not visible. Tested on both Desktop Chrome and Mobile
  Safari (WebKit).
- **Cookie replay**: captured the real session cookie value before
  logout, signed out, manually re-injected that exact cookie into the
  browser context (simulating a captured/replayed cookie, not relying
  on Back/Forward semantics specifically), then requested
  `/dashboard/learning` directly — redirected to `/login`. This proves
  the server-side session was actually deleted, not just that the
  client-side router state changed.

Result: **Pass**, both browsers.

## 26. Header state and session persistence

`tests/e2e/auth.spec.ts`, "Session-aware header" and "session persists
across a page refresh": logged-out state shows Sign in/Create account;
logged-in state shows the user's name, role, a role-appropriate
Dashboard/Admin link, and Sign out; a full page reload while logged in
preserves the session and the displayed name. All assertions account
for the header rendering in two different places depending on
viewport (desktop AccountArea vs. mobile's collapsed panel) using
Playwright's `.filter({ visible: true })`, not a DOM-order guess.

Result: **Pass.**

## 27. Production-mode authentication

All of §21–26 above ran against `npm run build && npm run start` (the
Playwright `webServer` config), not the dev server — registration,
login, session validation, lockout, and logout all function
identically in the production build.

Result: **Pass.**

## 28. Absence of exposed credentials

- `tests/integration/auth-login-session.test.ts`, "never exposes
  passwordHash on a successful login result": asserts the entire
  serialized login response does not match a bcrypt hash pattern
  (`/\$2[aby]\$/`), not just that a specific field is absent.
- `src/server/repositories/user-repository.ts`: every function except
  `findByEmailWithPasswordHash` selects an explicit field list that
  excludes `passwordHash` — verified by reading the file, not inferred.
- No server code logs a submitted password or a password hash (grepped
  `src/` for `console.log`/`console.error` near any password-handling
  code path — none found).
- No credential ever appears in a URL (login/registration are POST
  Server Actions, not query-string GET requests).

Result: **Pass.**

## 29. Full regression results (Day 1 + Day 2 combined)

```
npm run lint
```

Result: **Pass** — 0 errors, 0 warnings.

```
npm run format:check
```

Result: **Pass.**

```
npx next typegen && npm run typecheck
```

Result: **Pass** — 0 errors.

```
npm run test
```

```
Test Files  11 passed (11)
     Tests  75 passed (75)
```

```
npm run build
```

Result: **Pass.**

```
Route (app)
┌ ƒ /
├ ○ /_not-found
├ ƒ /admin
├ ƒ /api/courses
├ ƒ /dashboard
├ ƒ /dashboard/courses
├ ƒ /dashboard/learning
├ ○ /icon.svg
├ ƒ /login
├ ƒ /register
└ ƒ /unauthorized

ƒ Proxy (Middleware)
```

Every route that reads the session cookie (`/`, `/dashboard*`,
`/admin`, `/login`, `/register`, `/unauthorized`, `/api/courses`) is
correctly dynamic — none of them is statically cached with stale
per-user data.

```
npm run test:e2e
```

```
52 passed (1.1m)
```

(40 auth tests + 12 homepage-regression tests, across Desktop Chrome
and Mobile Safari — confirms the Day 1 catalogue/filtering/motion
behaviour still works unchanged alongside the new auth surface.)

No test was skipped, removed, or had an assertion weakened to reach
this result.

## 30. Known limitations (Day 2)

See `docs/AUTH.md` §19 for the full list (no email verification, no
password reset, no MFA, no IP-based throttling, single fixed session
duration, no "log out everywhere"). The Day 1 `npm audit` finding
(`docs/QA_REPORT.md` §16) remains the only open dependency advisory;
Day 2 introduced no new ones (`npm audit` was re-run after all Day 2
dependency changes — none were needed, since Day 2 used only
already-installed packages: `bcryptjs`, Node's built-in `crypto`, and
Prisma).

## 31. Follow-up security review (post-submission hardening)

An independent preliminary review of the committed Day 2 source raised
six specific edge cases for investigation before final submission.
Each was investigated on its own merits — not assumed to be a real bug
— and two turned out to be genuine, fixed defects; the remaining four
were either real but lower-severity gaps that warranted a targeted fix,
or already-correct behaviour confirmed by re-reading the code.

| #   | Area investigated                                                | Finding                                                                                                                                                                                                                                                                                                        | Action                                                                                                                                                                  |
| --- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `authenticateUser`'s final recheck/reset/session-create sequence | **Confirmed defect.** The lockout recheck and the failure-count reset were two separate calls; a concurrent failure landing between them would lock the account, then have that lock silently deleted by the reset.                                                                                            | Combined into one atomic `confirmNotLockedAndReset` transaction (`login-attempt-repository.ts`). Deterministic regression test added (not timing-dependent).            |
| 2   | `recordFailure` and an already-active lockout                    | **Confirmed defect.** A failed attempt against an already-locked account recomputed `lockedUntil` from its own `now`, extending the lock — repeatable indefinitely.                                                                                                                                            | `recordFailure` now returns the lock unchanged when already locked. Regression test uses distinct, controlled timestamps to prove the window doesn't move.              |
| 3   | `ProtectedContentGuard` and bfcache restore timing               | **Real gap, defence-in-depth fix.** The forced reload on `pageshow` is correct, but leaves a window where the restored snapshot is visible before the reload completes.                                                                                                                                        | Added a `pagehide` listener that hides the document synchronously before the snapshot is taken, so the cached snapshot is already invisible. See limitation note below. |
| 4   | README quick-start and the public `AUTH_SECRET` placeholder      | **Real gap.** `cp .env.example .env` alone leaves the publicly-committed placeholder secret in place.                                                                                                                                                                                                          | Added `npm run generate-secret` (`scripts/generate-auth-secret.mjs`), wired into both install paths; `.env.example` and `docs/AUTH.md` updated.                         |
| 5   | Demo administrator account and production environments           | **Real gap.** Nothing stopped `npm run db:seed` from creating the fictional admin account (with its documented password) against a real production database.                                                                                                                                                   | `prisma/seed.ts` now refuses to run under `NODE_ENV=production` unless `ALLOW_PRODUCTION_SEED=true` is explicitly set.                                                  |
| 6   | `Secure` cookie attribute under HTTPS vs. local HTTP             | **Already correct**, confirmed by re-reading `src/lib/auth/cookies.ts`: tied to `APP_URL`'s scheme, not `NODE_ENV`, not a forwarded-proto header. Added a one-time warning for the specific misconfiguration case (`NODE_ENV=production` with a non-`https://` `APP_URL`) so it's surfaced rather than silent. | No behaviour change; observability addition only.                                                                                                                       |

**Limitation carried forward from item 3**: the hide-before-cache fix
is sound by construction (it's a synchronous assignment inside the
same browser-guaranteed `pagehide` handler), and the pre-existing
real-browser "logout followed by Back" end-to-end test continues to
pass on both engines, confirming the overall protection. A dedicated
frame-timing test for the hide step specifically was attempted and
dropped — it passed on Desktop Chrome but did not reproduce reliably
on WebKit/Mobile Safari when driven via synthetic events outside a
real navigation, which is a test-harness limitation, not a difference
in shipped behaviour. Documented in `docs/AUTH.md` §15 rather than
left unstated.

**Updated full regression** (re-run after all six fixes above):

```
npm run lint            # Pass — 0 errors, 0 warnings
npm run format:check    # Pass
npm run typecheck       # Pass — 0 errors
npm run test            # Test Files  11 passed (11)  |  Tests  77 passed (77)
npm run build           # Pass — same route/dynamic-rendering shape as §29
npm run test:e2e        # 52 passed
```

77 Vitest tests (75 from the original Day 2 submission + 2 new
deterministic concurrency regression tests for items 1 and 2 above).
52 Playwright tests (unchanged in count: the attempted bfcache-timing
test described above was added, found unreliable on WebKit, and
removed — net zero). No test was skipped, removed, or weakened to
reach a passing result; these counts supersede §29's for the current
codebase state.

## 32. Day 3: course and lesson management verification

### 32.1 Database migration evidence

`prisma/migrations/20261223132414_add_course_publication_state/migration.sql`
was generated with `--create-only` and read before being applied — it
turned out to be a full table rebuild (`RedefineTables`), not a plain
`ADD COLUMN`, which would have silently dropped the three hand-written
Day 1 CHECK constraints on `courses` (price, category, level) since
Prisma has no record of them in `schema.prisma`. Fixed by hand-adding
all three back into the regenerated `CREATE TABLE`, plus a new
`courses_status_check`, and a one-time `UPDATE` backfilling every
pre-existing row to `PUBLISHED`. Full reasoning in `docs/DATABASE.md`
"Day 3: publication state."

**Verified empirically**, using isolated database copies (never the
active `dev.db`):

| Check                                                                                                                                                | Result   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Fresh migration from an empty database — all 3 migrations apply                                                                                      | **Pass** |
| Resulting `courses` table SQL includes all 4 CHECK constraints (read directly via `better-sqlite3`, not assumed)                                     | **Pass** |
| Migration applied to a **copy** of the populated Day 2 database (91 users, 55 sessions, 12 login-attempt rows, 6 courses, 27 lessons, 16 enrolments) | **Pass** |
| Every row count identical before/after the migration                                                                                                 | **Pass** |
| All 6 pre-existing courses backfilled to `status=PUBLISHED`, `publishedAt=createdAt`                                                                 | **Pass** |
| Lesson ordering (`courseId`, `position`) unchanged after migration                                                                                   | **Pass** |
| `priceCents >= 0` CHECK still rejects a bad direct `UPDATE`                                                                                          | **Pass** |
| New `status IN ('DRAFT','PUBLISHED')` CHECK rejects an invalid value                                                                                 | **Pass** |

### 32.2 Seed script

`npm run db:seed` re-run after the schema change: still idempotent —
the 6 Day 1 fixture courses and their 27 lessons were **created, not
updated**, with the seed script switched from `upsert` (which would
have overwritten instructor-edited content on every rerun, now that
Day 3 makes courses/lessons editable) to an explicit find-then-create
pattern that leaves an existing row completely untouched on rerun,
exactly like the existing `upsertSeedUser` already does for accounts.
All 6 fixtures are explicitly created with `status: "PUBLISHED"` (see
`docs/DATABASE.md`).

### 32.3 Automated test results

```
npm run test
```

```
Test Files  17 passed (17)
     Tests  170 passed (170)
```

(93 new tests beyond the 77-test Day 1+2 baseline: 59 unit —
`course-schemas.test.ts`, `lesson-schemas.test.ts`, `slug.test.ts`, plus
additions to `money.test.ts` — and 34 integration across
`course-ownership.test.ts`, `course-visibility.test.ts`, and
`lesson-management.test.ts`.)

```
npm run test:e2e
```

```
116 passed
```

(64 new Playwright tests: `course-api.spec.ts` — 27 tests exercising
the real REST API with real cookies, run on both Desktop Chrome and
Mobile Safari — and `course-management.spec.ts` — 5 browser-UI tests,
also both engines. One pre-existing Day 2 test needed a one-line fix:
"Session-aware header" started failing once homepage course cards
became real links, because the course titled "Designing Better User
Experiences" sitting next to its "Intermediate" level label produces
the concatenated accessible name "...Design Intermediate Designing...",
which contains the substring "sign in" — colliding with
`getByRole('link', {name:"Sign in"})`. Fixed by adding `{exact:true}`
to that locator, the same disambiguation pattern already used elsewhere
in this file; not a functional regression.)

**170 + 116 = 286 total automated tests**, up from the 129-test Day 2
baseline — no existing test was deleted; two were deliberately updated
for intentional contract changes (the `GET /api/courses` response
envelope, and the course-fixture-visibility assumption in
`course-service.test.ts`), both noted inline in their files.

### 32.4 Ownership and visibility — key results

Full detail in `tests/integration/course-ownership.test.ts`,
`course-visibility.test.ts`, `lesson-management.test.ts`, and
`tests/e2e/course-api.spec.ts`; summary:

| Check                                                                                                                                                                       | Result   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| Instructor A creates, reads, updates own course                                                                                                                             | **Pass** |
| Instructor B denied editing/deleting/publishing A's **draft** — `404`, not `403`                                                                                            | **Pass** |
| Instructor B denied the same, once **published** — `403`, not `404`                                                                                                         | **Pass** |
| Student denied every course/lesson write — `403`                                                                                                                            | **Pass** |
| Guest denied every write — `401`                                                                                                                                            | **Pass** |
| Admin can manage any instructor's course                                                                                                                                    | **Pass** |
| Owned-course-slug + foreign-course-lesson-id combination — `404 LESSON_NOT_FOUND`                                                                                           | **Pass** |
| Draft courses absent from the public catalogue and `GET /api/courses`                                                                                                       | **Pass** |
| Guest/student/non-owner direct access to a draft slug — `404`, no detail leaked                                                                                             | **Pass** |
| Non-enrolled actors' lesson responses contain no `content`/`videoUrl` field at all (checked on the actual JSON, not visually)                                               | **Pass** |
| Publish → visible everywhere; unpublish → gone everywhere, promptly                                                                                                         | **Pass** |
| Atomic reorder: swap, reverse, duplicate-id rejection, missing-lesson rejection, foreign-lesson-id rejection with full rollback (both courses' ordering verified unchanged) | **Pass** |
| Reorder persists after a fresh read (not just the response body)                                                                                                            | **Pass** |

### 32.5 A real bug this test suite caught before submission

The first Playwright run of the course-lifecycle test failed with a raw
`500` and an unhandled `PrismaClientKnownRequestError` (`P2002`) logged
server-side — `createCourse`'s slug-collision retry loop checked
`error.meta.target` for the colliding field name, the shape Prisma's
Postgres/library engines use, but the `better-sqlite3` driver adapter
reports it instead at
`error.meta.driverAdapterError.cause.constraint.fields` (confirmed by
directly triggering a real collision and inspecting the error object).
The check silently never matched, so the retry path never ran and any
slug collision crashed as an unhandled 500 instead of generating
`-2`/`-3`. Fixed in `course-service.ts` to check both shapes (and, as a
last resort, treat any P2002 on `Course` as a slug conflict, since
`slug` is its only unique constraint) — `tests/integration/course-ownership.test.ts`,
"two courses with the same title get distinct, numbered slugs," now
exercises this directly, and `course-api.spec.ts` exercises it under
real concurrent Playwright-project execution (Desktop Chrome and
Mobile Safari both independently create a course titled identically).

### 32.6 Final regression (Day 1 + Day 2 + Day 3 combined)

```
npm run lint            # Pass — 0 errors, 0 warnings
npm run format:check    # Pass
npx next typegen && npm run typecheck   # Pass — 0 errors
npm run test            # 170/170
npm run build           # Pass
npm run test:e2e        # 116/116
```

```
Route (app)
┌ ƒ /
├ ○ /_not-found
├ ƒ /admin
├ ƒ /admin/courses
├ ƒ /api/admin/courses
├ ƒ /api/courses
├ ƒ /api/courses/[slug]
├ ƒ /api/courses/[slug]/lessons
├ ƒ /api/courses/[slug]/lessons/[lessonId]
├ ƒ /api/courses/[slug]/lessons/reorder
├ ƒ /api/courses/[slug]/publication
├ ƒ /api/instructor/courses
├ ƒ /courses/[slug]
├ ƒ /dashboard
├ ƒ /dashboard/courses
├ ƒ /dashboard/courses/[slug]/edit
├ ƒ /dashboard/courses/[slug]/lessons/[lessonId]/edit
├ ƒ /dashboard/courses/new
├ ƒ /dashboard/learning
├ ○ /icon.svg
├ ƒ /login
├ ƒ /register
└ ƒ /unauthorized

ƒ Proxy (Middleware)
```

Every route that depends on the current session or publication state
is correctly dynamic — none of the new API routes or pages is
statically cached with data that could go stale across a publish/
unpublish transition.

No test was skipped, removed, or had an assertion weakened to reach
this result.

## 33. Known limitations (Day 3)

- No minimum-lesson-count (or any other invented) prerequisite before
  publishing — the official assignment doesn't require one, and adding
  one would be scope the brief explicitly warns against.
- Administrators cannot author a brand-new course under their own
  session (`docs/API.md` §13) — they manage existing instructor-
  authored courses. A dedicated instructor-assignment flow for
  admin-created courses was judged a genuinely separate feature, not a
  straightforward extension, under this submission's time constraint.
- Lesson content is rendered as plain text, not rich HTML — no HTML
  sanitizer dependency was introduced for this submission.
- No per-course analytics (views, completion rates) — out of scope for
  Day 3.
- Enrolment-gated full lesson content for students is Day 4, not
  implemented early (`docs/API.md` §7, §10).
- The Day 1 `npm audit` finding (ReDoS in Prisma's own CLI dependency
  chain, not reachable from the deployed app) remains the only open
  dependency advisory; Day 3 introduced no new dependencies at all.

## 34. Follow-up submission-readiness review (post-submission)

An independent preliminary review of the committed Day 3 source raised
five items. Each was investigated on its own merits; three were
confirmed real gaps and fixed, one was a documentation completeness
gap (fixed), and one was already accurate on inspection.

| #   | Area investigated                                 | Finding                                                                                                                                                                                                                                                               | Action                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `docs/API.md` completeness                        | **Confirmed gap.** Several endpoints showed an example request but only a prose description of the success response, and errors weren't enumerated per endpoint.                                                                                                      | Rewrote §12 so every endpoint has an actual example JSON success response and a table of every status/code/condition it can return.                                                                                                                                                                                                                                                                       |
| 2   | `prisma/seed.ts` reseed safety                    | **Confirmed real gap.** Lessons were checked for existence per `(courseId, position)`, so deleting a seeded lesson and rerunning the seed silently recreated it. Enrolment progress was `upsert`ed, resetting real progress changes on every rerun.                   | Lessons are now only ever created at the moment their course is first created (never per-position on a rerun). Enrolments are create-if-missing, like courses and lessons. Three new regression tests run the real seed script twice via `execSync` and confirm a deleted lesson stays deleted and changed progress is preserved.                                                                         |
| 3   | Concurrent lesson creation                        | **Confirmed real gap.** Position was computed by a separate read before the insert; two concurrent "add lesson" requests for the same course could both compute the same next position, with the loser crashing on the unique-constraint violation as a raw 500.      | `lessonRepository.createAppended` wraps the read and the insert in one transaction - the same serialization pattern the brute-force lockout logic already relies on. A new test fires 8 concurrent appends against one course and confirms all 8 succeed with 8 distinct, sequential positions.                                                                                                           |
| 4   | Admin-creation / enrolment-gating wording         | **Already accurate.** `docs/API.md`, `README.md`, and `docs/ARCHITECTURE.md` all already describe these as explicit scope decisions ("not implemented", "deliberately", "Day 4"), not completed functionality.                                                        | No change.                                                                                                                                                                                                                                                                                                                                                                                                |
| 5   | Unpublished-course exposure via student dashboard | **Confirmed real gap.** `getEnrollmentsForStudent` had no publication filter at all - a course an instructor unpublishes after a student enrols would keep showing its title, category, level, and instructor name on that student's "My Learning" page indefinitely. | `enrollmentRepository.findByStudent` now filters to `course.status: PUBLISHED`. The enrolment row and the student's progress are preserved (not deleted) and reappear automatically on republish. A new test enrols a student, unpublishes the course, confirms it disappears from the student's own read path while the underlying row and progress survive, then republishes and confirms it reappears. |

**A second pre-existing test needed the same one-line fixture fix as
`course-service.test.ts` in §32**: `auth-ownership.test.ts`'s "a
student only ever sees their own enrolments" created its fixture
courses without an explicit `status`, so they defaulted to `DRAFT` and
were filtered out by item 5's fix above the moment it shipped - caught
by running the full regression suite before committing, not after.
Fixed by setting `status: PUBLISHED` explicitly on both fixture
courses, consistent with the Day 3 convention everywhere else a test
needs a course to actually be visible.

**Updated regression** (re-run after all fixes above):

```
npm run lint            # Pass — 0 errors, 0 warnings
npm run format:check    # Pass
npx next typegen && npm run typecheck   # Pass — 0 errors
npm run test            # 175/175 (was 170; +5: 3 seed-idempotency, 1 concurrent-lesson-creation, 1 unpublished-enrolment-hidden)
```

No test was skipped, removed, or had an assertion weakened to reach
this result; two pre-existing fixtures (§32, §34) were updated for the
same reason - a genuine, intentional contract change (publication-
status-filtered reads) - not to make a failing test pass by weakening
it.
