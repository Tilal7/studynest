<p align="center">
  <img src="public/brand/wordmark.svg" alt="StudyNest" height="48" />
</p>

<p align="center"><em>Make room for what you want to learn.</em></p>

StudyNest is a learning platform for discovering courses in
development, design, data science and business, with registration,
login, role-protected dashboards, full instructor course/lesson
management, student enrolment, a lesson player with server-verified
progress tracking, server-side search/filter/sort/pagination across the
course catalogue, secure course cover-image uploads and a functional
administrative workspace (user role management, course
publication/deletion), and - as of Day 7 - registration/login rate
limiting, hardened request/CORS validation, global error boundaries, a
branded 404, security headers and a Content Security Policy, a
genuinely isolated automated-test environment, and an evidence-based
security review (see [`docs/SECURITY.md`](docs/SECURITY.md)). This is
the **Day 7** build of a 12-week internship project. **New here? Start
with [`docs/REVIEWER_GUIDE.md`](docs/REVIEWER_GUIDE.md).**

![StudyNest homepage](docs/screenshots/home-desktop.png)

## Features implemented (Day 1 + Day 2 + Day 3 + Day 4 + Day 5 + Day 6 + Day 7)

**Day 1 — catalogue and database:**

- A relational database (User, Course, Lesson, Enrollment) with real
  migrations, documented constraints, and verified integrity checks —
  see [`docs/DATABASE.md`](docs/DATABASE.md).
- A responsive homepage that reads courses from the database through a
  shared server-side service — the same function backs both the
  rendered page and the public API.
- A public `GET /api/courses` endpoint.
- An original brand identity, color system (contrast-checked), and a
  signature motion composition — see
  [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md).

**Day 2 — authentication and role-protected dashboards:**

- Registration and login with server-side Zod validation, async bcrypt
  password hashing (cost 11), and a password-visibility toggle.
- Database-backed opaque sessions (HttpOnly cookie, 7-day expiry) and
  genuine server-side logout — replaying an old session after logout
  fails.
- Database-backed brute-force protection: 5 failed attempts locks an
  account for 15 minutes, applied identically to nonexistent accounts.
- Role-protected routes (`/dashboard/learning`, `/dashboard/courses`,
  `/admin`) checked directly in every page, not only in a shared layout
  — a student or instructor visiting another role's page is redirected
  to `/unauthorized`.
- A session-aware header (name, role, dashboard/admin link, sign out)
  and two-layer protection against the browser back-forward cache
  exposing protected content after logout.
- Full design, threat model, and limitations in
  [`docs/AUTH.md`](docs/AUTH.md).

**Day 3 — course and lesson management API with ownership rules:**

- Full course CRUD (create/list/retrieve/update/delete) and
  publish/unpublish, validated server-side and authorised per
  instructor — a non-owning instructor gets `404` for someone else's
  draft and `403` for their published course (never enough to tell
  which, for a draft — see [`docs/API.md`](docs/API.md) §6).
- Full lesson CRUD plus atomic, transactional reordering that can't
  violate the existing unique-position constraint and rolls back
  completely on an invalid request.
- A REST API (`/api/courses/...`) with a consistent
  `{success,data}`/`{success,error}` envelope, documented status codes,
  and CSRF protection for every mutation — full reference in
  [`docs/API.md`](docs/API.md).
- Publication visibility enforced as a security rule at the service
  layer: draft courses and their lessons are invisible to everyone but
  their owner and administrators, across the homepage, the API, and
  the public course-detail page alike.
- An instructor course-management workspace (My Courses with
  Draft/Published counts, a course editor, and a lesson manager with
  Move Up/Down reordering) and a public `/courses/[slug]` detail page
  with a branded not-found page for bad slugs.

**Day 4 — enrolment, student dashboard and progress tracking:**

- Students enrol in published courses (free or paid - no real payment
  is ever collected), with database-enforced duplicate prevention and
  idempotent re-enrol/concurrent-enrol handling.
- A real student dashboard: enrolled-course count, lessons-completed
  count, average progress, a "Continue Learning" area, and a
  meaningful empty state for new students - no invented statistics.
- A functional lesson player (`/learn/[slug]/[lessonId]`) with
  previous/next navigation in the course's real lesson order, a
  curriculum sidebar with completion ticks, a styled (non-functional)
  video placeholder, and a mark-complete/incomplete control.
- Server-derived progress (`completed / total lessons`, never a
  client-writable field) kept consistent across the dashboard,
  course-detail page, and player - verified after every mutation and
  after refresh/logout/login.
- Lesson content is protected by a composed entitlement check (course
  visibility is always the outer gate; enrolment only ever adds
  access, never overrides it) - a non-enrolled student guessing a
  lesson URL directly is denied; an owning instructor/admin can
  preview without creating a completion record.
- A database-level cross-course integrity guarantee for completion
  records (composite foreign keys, proven by tests that write through
  Prisma Client directly, bypassing the service layer) - see
  [`docs/DATABASE.md`](docs/DATABASE.md).

**Day 5 — course discovery: search, filters, sorting and pagination:**

- Server-side, case-insensitive **search** across course title and
  description, combined correctly with category/level filters (never
  one single `OR` across everything) — literal `%`/`_`/apostrophe
  handling verified against this project's actual SQLite adapter, not
  assumed from Postgres documentation.
- Four **sort** options (newest, price ascending/descending, title A–Z)
  with a deterministic tie-breaker, applied to the full filtered result
  set before pagination, never only within one page.
- **Server-side pagination** (9 per page) with accurate counts and
  Previous/Next/numbered-page navigation — the full result set is never
  fetched and sliced in the browser.
- The entire discovery state lives in the **URL** — shareable, restored
  on refresh, and correct across browser Back/Forward.
- A debounced (350ms) search input, active-filter chips with individual
  removal, a one-click reset, and a helpful empty state — all reachable
  and usable on mobile.
- A fourth course category, **Business**, added via a hand-authored
  migration that preserves every Day 1–4 constraint and the Day 4
  composite-foreign-key integrity guarantee — see
  [`docs/DATABASE.md`](docs/DATABASE.md).
- 21 published seed courses across all four categories and all three
  difficulty levels, including several free courses — see
  [`docs/REVIEWER_GUIDE.md`](docs/REVIEWER_GUIDE.md) for a verified
  filtered URL.

**Day 6 — secure course cover images and administration:**

- Optional course cover-image upload on **both** the course-creation
  form and the course editor (JPEG/PNG/WebP, 2 MiB limit), validated by
  actual binary signature and decoded image content, not file extension
  or declared MIME type — rejects SVGs, scripts, renamed files,
  corrupted images, and animated input. Re-encoded server-side to a
  static, metadata-stripped WebP (max 1200px wide, never upscaled) —
  see [`docs/UPLOADS.md`](docs/UPLOADS.md).
- Server-generated, unguessable storage filenames outside the public
  webroot; images are served through an authorisation-aware route (not
  `next/image`'s shared cache) so an unpublished course's cover is
  never exposed to the public.
- Consistent cover-image display — a 16:9 frame, never stretched — on
  catalogue cards, search results, the course detail page, the student
  and instructor dashboards, and the admin course table, with a
  coherent branded placeholder (per category) for courses with no
  cover.
- A real **admin overview** (`/admin`): live counts of students,
  instructors, administrators, courses (published/draft split), and
  enrolments — no fabricated metrics.
- An **admin users table** (`/admin/users`): name, email, role, joined
  date, and a guarded role-change control — self-demotion is always
  blocked, the platform can never lose its last administrator (verified
  under genuine concurrent attempts, not just assumed), and an
  instructor/student with existing courses/enrolments can't be moved
  off that role without first resolving them. A genuine role change
  revokes the affected user's existing sessions — see
  [`docs/ADMIN.md`](docs/ADMIN.md).
- An **admin courses table** (`/admin/courses`): cover thumbnail,
  instructor, status, lesson/enrolment counts, last-updated timestamp,
  and direct publish/unpublish/delete actions reusing the exact same
  validated service the instructor dashboard uses — deletion requires a
  confirmation that discloses its real consequences (lessons,
  enrolments, completion history, cover removal).

**Day 7 — testing, error handling and security hardening:**

- A genuinely isolated automated-test environment: a dedicated
  temporary SQLite database, uploads directory, `AUTH_SECRET`, and
  port for every Playwright run — it never touches a developer's real
  `prisma/dev.db` or `uploads/` directory.
- Registration and login rate limiting (distinct global and per-email
  buckets), layered on top of the existing per-account brute-force
  lockout, atomic under concurrency and checked before any password
  hashing runs.
- Hardened `AUTH_SECRET`/`APP_URL` validation (rejects the public
  placeholder, an under-length secret, and a production deployment
  that would issue cookies without `Secure`), a real CORS/CSRF
  Origin-validation bypass found and fixed, and a JSON body parser
  that enforces its size ceiling on the real byte stream rather than a
  trusted `Content-Length` header.
- A four-level error-boundary hierarchy (root, `(site)`, global, plus
  a branded 404) and a narrow, correlation-ID-based server error log
  that never echoes raw error detail to the client.
- Global security headers and a Content Security Policy, verified
  across the app's main journeys with zero CSP violations.
- A full, evidence-based security review —
  [`docs/SECURITY.md`](docs/SECURITY.md) — including a Git-history
  secrets audit (Gitleaks, zero findings) and a three-role manual test
  checklist — [`docs/MANUAL_TESTS.md`](docs/MANUAL_TESTS.md).

Unit, integration and Playwright end-to-end tests cover all seven
days; a GitHub Actions CI workflow runs all of them on every push,
with a freshly generated (never hardcoded) `AUTH_SECRET` per run.

Not implemented yet (by design - this is scoped to Day 7, not Day 8):
payments, checkout, and email notifications. See
[Day 1-7 scope and limitations](#day-1-7-scope-and-limitations).

## Technology stack

| Layer            | Choice                                                       |
| ---------------- | ------------------------------------------------------------ |
| Framework        | Next.js (App Router), React, TypeScript (strict)             |
| Styling          | Tailwind CSS v4                                              |
| Motion           | `motion` (Framer Motion's successor package)                 |
| Database         | SQLite via Prisma ORM 7 (`@prisma/adapter-better-sqlite3`)   |
| Image processing | `sharp` (validation, resizing, re-encoding to WebP)          |
| Validation       | Zod                                                          |
| Password hashing | bcryptjs, async, cost-11 (see `docs/AUTH.md` for benchmarks) |
| Testing          | Vitest (unit/integration), Playwright (e2e)                  |
| Tooling          | ESLint, Prettier, GitHub Actions                             |

Full reasoning for each choice is in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Prerequisites

- Node.js 24.x
- No external database, Docker, or account signup required

## Installation

**macOS / Linux / Git Bash (bash):**

```bash
git clone https://github.com/Tilal7/studynest.git
cd studynest
npm install
cp .env.example .env
npm run generate-secret
npm run db:migrate:deploy
npm run db:seed
npm run dev
```

**Windows (PowerShell):**

```powershell
git clone https://github.com/Tilal7/studynest.git
Set-Location studynest
npm install
Copy-Item .env.example .env
npm run generate-secret
npm run db:migrate:deploy
npm run db:seed
npm run dev
```

`npm run generate-secret` replaces the `AUTH_SECRET` placeholder in your
new `.env` with a freshly generated random value — see
[Environment configuration](#environment-configuration) for why this
matters and what to do if you'd rather generate it by hand.

Then open [http://localhost:3000](http://localhost:3000).

`npm install` runs `prisma generate` automatically via its `postinstall`
script.

> **Windows note:** if `npm run test` fails with `Cannot find module
@rollup/rollup-<platform>` or `@rolldown/binding-<platform>`, this is
> a known npm optional-dependency bug
> ([npm/cli#4828](https://github.com/npm/cli/issues/4828)), not a
> project issue — see [`docs/QA_REPORT.md`](docs/QA_REPORT.md) §1 for
> the one-line fix.

## Environment configuration

Copy `.env.example` to `.env` and adjust if needed:

```
DATABASE_URL="file:./prisma/dev.db"   # required
APP_URL="http://localhost:3000"       # required — also controls the session cookie's Secure flag
AUTH_SECRET="..."                     # required — keys the session-token digest, see docs/AUTH.md §6
```

`AUTH_SECRET` keys the HMAC digest every session token is stored under
(`docs/AUTH.md` §6) — the value committed in `.env.example` is a public
placeholder, not something safe to actually run with, which is why the
install steps above call `npm run generate-secret` to overwrite it in
your local `.env`. To generate one by hand instead:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## Database: migrations and seeding

```bash
npm run db:migrate        # create + apply a migration during development
npm run db:migrate:deploy # apply existing migrations only (CI / fresh clone)
npm run db:seed           # idempotent — safe to run repeatedly
npm run db:studio         # browse the database in Prisma Studio
npm run db:reset          # drop, re-migrate, and re-seed (local dev only)
```

See [`docs/DATABASE.md`](docs/DATABASE.md) for the full schema, ER
diagram, and the reasoning behind every constraint and index.

## Development and production

```bash
npm run dev     # start the dev server
npm run build   # production build
npm run start   # run the production build
```

## API documentation

Full reference for every endpoint — request/response shapes, status
codes, the CSRF/Origin policy, role and ownership rules, and a
reproducible reviewer workflow for calling protected endpoints from a
script — is in [`docs/API.md`](docs/API.md). Cover-image upload/
delivery is documented in full in
[`docs/UPLOADS.md`](docs/UPLOADS.md); the administration endpoints and
role-change policy in [`docs/ADMIN.md`](docs/ADMIN.md).

```bash
curl http://localhost:3000/api/courses
curl "http://localhost:3000/api/courses?category=DESIGN&level=BEGINNER"
```

```json
{
  "success": true,
  "data": {
    "courses": [
      {
        "title": "...",
        "slug": "...",
        "priceCents": 4900,
        "instructorName": "...",
        "lessonCount": 5
      }
    ]
  }
}
```

Password hashes and other sensitive `User` fields are never included —
verified in `tests/integration/course-service.test.ts` and
`tests/e2e/course-api.spec.ts`.

## Authentication

Registration (`/register`) and login (`/login`) are Next.js Server
Actions, not REST endpoints. See
[`docs/AUTH.md`](docs/AUTH.md) for the complete design — architecture,
session/cookie handling, the brute-force lockout policy, CSRF
considerations, and a role-permission matrix — and the table below for
fictional accounts you can sign in with after seeding:

| Role                                    | Email                          | Password             |
| --------------------------------------- | ------------------------------ | -------------------- |
| Student (several courses)               | `olivia.bennett@example.com`   | `StudyNest123!`      |
| Student (different courses - see below) | `daniel.okafor@example.com`    | `StudyNest123!`      |
| Instructor                              | `hannah.whitfield@example.com` | `StudyNest123!`      |
| Instructor (second seat)                | `marcus.ferreira@example.com`  | `StudyNest123!`      |
| Administrator                           | `admin@studynest.example`      | `StudyNestAdmin123!` |

Olivia and Daniel are enrolled in different (seeded) courses - e.g.
Olivia is enrolled in "Python for Data Analysis" and Daniel is not, so
Daniel's account is useful for demonstrating that a non-enrolled
student cannot open that course's lesson content by guessing its URL.
See [`docs/REVIEWER_GUIDE.md`](docs/REVIEWER_GUIDE.md) for the exact
walkthrough.

These are fictional, local-evaluation-only credentials — see
`docs/AUTH.md` §17 for the full list and §18 for what to check per role.
The two instructor accounts above own different courses in the seed
data, which is exactly what `tests/integration/course-ownership.test.ts`
and `tests/e2e/course-api.spec.ts` use to verify that one instructor
can never edit, publish, delete, or manage lessons in another's course.

## Testing

```bash
npm run lint          # ESLint
npm run format:check  # Prettier
npm run typecheck     # tsc --noEmit
npm run test          # Vitest: unit + integration (real, disposable SQLite databases) - 370 tests
npm run test:e2e      # Playwright: Desktop Chrome + Mobile Safari against the production build - 196 tests
```

`npm run test` and `npm run test:e2e` are two separate, single
commands — there is no combined script, so both are documented here
exactly as run. Every Vitest integration test provisions its own
disposable SQLite database (never `prisma/dev.db`); every Playwright
run provisions its own temporary database, uploads directory,
`AUTH_SECRET`, and port (`tests/e2e/prepare-test-env.ts`) before the
production server under test is ever started — a run never touches a
developer's real `prisma/dev.db` or `uploads/` directory, and
`test:e2e` builds the production bundle itself first, so no separate
build step is required beforehand.

Actual results from the most recent run of every command above —
including the required duplicate-enrolment/duplicate-slug/invalid-progress
rejection tests, a live database-write verification, and the Day 7
security-regression suite — are recorded in
[`docs/QA_REPORT.md`](docs/QA_REPORT.md). The full, evidence-based
security review is [`docs/SECURITY.md`](docs/SECURITY.md); the
three-role manual test checklist is
[`docs/MANUAL_TESTS.md`](docs/MANUAL_TESTS.md).

## Architecture

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full product
overview, technology justification, request-flow diagrams, and security
considerations. See [`docs/AUTH.md`](docs/AUTH.md) specifically for
authentication. See [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) for
coding conventions.

## Day 1-7 scope and limitations

**Implemented:** database schema + migrations, seed data, registration,
login, logout, sessions, brute-force protection, role-protected
dashboards, full course + lesson management (create, read, update,
delete, publish/unpublish, reorder) with server-side validation and
ownership/role enforcement, student enrolment (free and paid, no real
payment collection), a lesson player with previous/next navigation and
mark-complete/incomplete, server-derived progress tracking kept
consistent across the dashboard, course page, and player, course
discovery (search, category/level filters, sorting, pagination) backed
entirely by server-side database queries, validated course cover-image
upload/replace/remove with consistent display everywhere a course
appears, a functional administrative workspace (overview, users
with guarded role changes, courses with publish/unpublish/delete),
registration/login rate limiting, hardened request/CORS validation,
global error boundaries and a branded 404, security headers and a
Content Security Policy, a genuinely isolated automated-test
environment, and a full evidence-based security review — see
`docs/AUTH.md` §19, `docs/API.md`, `docs/UPLOADS.md`, `docs/ADMIN.md`,
and `docs/SECURITY.md` §25 for the full, current list of known
limitations (e.g. no email verification, no password reset, no
locale-aware title-sort collation, cover storage is
local-filesystem-only and not deployment-persistent, no general
user-account deletion, no orphan cover-file cleanup job, rate limiting
uses global rather than true per-client buckets, and the CSP still
requires `'unsafe-inline'` for script/style sources).

**Not implemented** — and nothing fakes them: payments of any kind
(enrolment is always instant and free of real payment collection,
regardless of a course's listed price), administrator-authored courses
(admins manage existing instructor-authored courses, but don't create
new ones under their own session — see `docs/API.md` §14 for why), and
email notifications of any kind — all explicitly scoped to Day 8, not
implemented early. Non-enrolled students and guests see lesson titles
only, never lesson content or a real video.

## Credits

Built with [Next.js](https://nextjs.org), [Prisma](https://www.prisma.io),
[Tailwind CSS](https://tailwindcss.com), and [Motion](https://motion.dev).
Typefaces: [Manrope](https://fonts.google.com/specimen/Manrope) and
[DM Sans](https://fonts.google.com/specimen/DM+Sans) (Google Fonts, Open
Font License). All people, course content, and sample records are
fictional.

**Project maintainer:** Muhammad Tilal Shahzad Gill
