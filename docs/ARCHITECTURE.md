# StudyNest Architecture

## 1. Product overview

StudyNest is a digital learning platform where students discover courses,
track progress through structured lessons, and instructors publish
curricula for others to follow. Day 1 built the foundation: a relational
schema for students, instructors, courses and lessons, and a
database-driven homepage. Day 2 added real authentication — registration,
login, logout, database-backed sessions, brute-force protection, and
role-protected dashboards for each role. Day 3 adds full course and
lesson management (create/edit/publish/delete, server-side ownership
enforcement) on top of that foundation. The guiding idea, "make room for
what you want to learn," still shapes the public homepage around
discovery rather than account management or marketing — every addition
since Day 1 has been additive to that experience, not a redesign of it.

## 2. Product scope and user roles

All three roles are now exercised by real, logged-in-user functionality,
not just seed data:

| Role         | Implemented (Day 1-3)                                                                           | Future (Day 4+)                        |
| ------------ | ----------------------------------------------------------------------------------------------- | -------------------------------------- |
| `STUDENT`    | Register, log in/out, view own enrolments + progress at `/dashboard/learning`                   | Enrol in courses, mark lesson progress |
| `INSTRUCTOR` | Register, log in/out; create, edit, publish/unpublish, and delete their own courses and lessons | —                                      |
| `ADMIN`      | Log in/out (seeded only), view platform summary, manage any instructor's courses/lessons        | Account/content moderation             |

The public homepage remains anonymous and read-only for browsing the
catalogue; draft courses never appear there. Registration, login, the
dashboards, and course/lesson management are the authenticated surface
— see `docs/AUTH.md` for the auth design, `docs/API.md` for the
course/lesson API, and §13 below for what's deliberately still out of
scope.

## 3. Technology stack and justification

| Choice                                         | Reason                                                                                                                                                                                                                                                          |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Next.js (App Router) + React**               | Server Components let the homepage query the database directly on the server with no client-side fetch waterfall, while still allowing isolated client components for motion/interaction. One framework covers routing, the API route, and rendering.           |
| **TypeScript (strict)**                        | Course/lesson/enrolment shapes cross several boundaries (DB → service → API → UI); strict types catch mismatches at compile time rather than in production.                                                                                                     |
| **Tailwind CSS v4**                            | Utility classes keep the design system (tokens, spacing, type scale) colocated with markup instead of drifting across separate stylesheet files, and v4's CSS-based `@theme` config maps cleanly onto the brand tokens in `docs/DESIGN_SYSTEM.md`.              |
| **Prisma ORM 7**                               | Typed query client generated from a single schema file, plus a real migration history — directly satisfies the Day 1 requirement for reproducible migrations rather than ad-hoc SQL. Prisma 7 moved SQLite connections to driver adapters (see §11 trade-offs). |
| **SQLite (`better-sqlite3` adapter)**          | Zero external services for an evaluator to configure — `npm install && npm run db:migrate:deploy && npm run db:seed` is enough. A single committed schema with standard SQL types keeps the Postgres migration path (§13) mechanical.                           |
| **Zod**                                        | Validates shapes Prisma's type system can't enforce at the database layer — e.g. rejecting a negative price or an out-of-range progress value before it reaches a service function, and validating API query parameters.                                        |
| **bcryptjs**                                   | Pure-JS password hashing with no native build step, so `npm install` doesn't require a C++ toolchain. Used async-only (never `hashSync`/`compareSync`) on every request path — see `docs/AUTH.md` §4 for why that matters for a pure-JS implementation.         |
| **Vitest**                                     | Fast, Jest-compatible unit/integration runner that shares Vite's config and transform pipeline with the rest of the toolchain.                                                                                                                                  |
| **Playwright**                                 | Real-browser acceptance tests for the homepage (desktop + mobile viewports, keyboard navigation, console-error checks) — something a unit test runner can't exercise.                                                                                           |
| **ESLint + Prettier**                          | `eslint-config-next` catches framework-specific mistakes (e.g. using `<img>` instead of `next/image`); Prettier removes formatting bikeshedding from code review.                                                                                               |
| **motion** (Framer Motion's successor package) | Declarative, transform/opacity-based animation with built-in `prefers-reduced-motion` support, used sparingly for the hero and course-card entrance (see §14 of the brief / `docs/DESIGN_SYSTEM.md`).                                                           |

No Docker, external database account, or microservice is required — the
brief explicitly asks evaluator setup to stay simple, and a modular
monolith is the right size for a 12-week internship project.

## 4. Communication flow

```mermaid
flowchart LR
    Browser["Browser"] -->|"GET /"| Page["Server Component\nsrc/app/(site)/page.tsx"]
    Browser -->|"GET /api/courses"| Route["Route Handler\nsrc/app/api/courses/route.ts"]
    Page --> Service["Course Service\nsrc/server/services/course-service.ts"]
    Route --> Service
    Service --> Repo["Course Repository\nsrc/server/repositories/course-repository.ts"]
    Repo --> Prisma["Prisma Client\nsrc/lib/prisma.ts"]
    Prisma --> DB[("SQLite\nprisma/dev.db")]
```

Both the server-rendered homepage and the public JSON API call the same
service function — there is exactly one code path that knows how to read
courses from the database, so the two surfaces can never drift apart (see
§7 and §11.1 for why the homepage doesn't fetch its own API over HTTP).
The equivalent diagram for authentication/session traffic is in
`docs/AUTH.md` §2.

## 5. Folder organisation

```
src/
├── app/
│   ├── (site)/           # Homepage, dashboards, admin, unauthorized - share SiteHeader/Footer
│   │   ├── admin/
│   │   ├── dashboard/    # /dashboard (role router), /dashboard/learning, /dashboard/courses
│   │   ├── unauthorized/
│   │   └── page.tsx      # Homepage (Server Component)
│   ├── api/
│   │   ├── courses/         # GET/POST /api/courses, [slug], [slug]/publication, [slug]/lessons/...
│   │   ├── instructor/      # GET /api/instructor/courses
│   │   └── admin/           # GET /api/admin/courses
│   ├── courses/[slug]/      # Public course-detail page + not-found.tsx (Day 3)
│   ├── login/            # page.tsx + actions.ts (Server Action) + form-state.ts
│   ├── register/         # page.tsx + actions.ts (Server Action) + form-state.ts
│   └── layout.tsx        # Root HTML shell - fonts, MotionProvider (no header/footer here)
│   # dashboard/courses/ (Day 3): actions.ts (Server Actions calling the
│   # same services as the REST routes), new/, [slug]/edit/,
│   # [slug]/lessons/[lessonId]/edit/ - instructor course+lesson management
├── components/
│   ├── auth/             # Login/register forms, field primitives, bfcache guard
│   ├── dashboard/        # DashboardShell, ProgressBar
│   ├── layout/           # Nav, footer, session-aware AccountArea
│   ├── courses/          # Course card, catalogue grid, filter controls, Day 3 form fields + status badge + confirm button
│   ├── motion/           # Reusable motion primitives (reveal, stagger)
│   └── ui/               # Generic, content-agnostic primitives (badge, button)
├── features/
│   └── courses/          # Feature-level composition: wires components + data together
├── lib/
│   ├── auth/             # normalizeEmail, password, session-token, cookies, Zod schemas
│   ├── api/              # Day 3: response envelope, ServiceError, origin/CSRF + body-parsing helpers
│   ├── courses/          # Day 3: course/lesson Zod schemas, slug generation
│   └── ...                 # Prisma client, formatting, cn()
├── server/
│   ├── auth/             # getCurrentUser/requireUser/requireRole, logoutAction, course-authorization.ts (Day 3)
│   ├── repositories/     # Direct Prisma queries, one file per model
│   └── services/         # Business rules + validation on top of repositories
├── types/                # Shared TypeScript types/DTOs used across layers
└── proxy.ts              # Cache headers + non-authoritative redirect (Next.js 16's renamed middleware.ts)
```

Presentation (`components`, `features`) never imports Prisma directly;
it only calls `server/services`, which is the sole caller of
`server/repositories`. This keeps database access server-side (required
since SQLite file access cannot happen in the browser). Day 2 added
`server/auth` as the single seam every protected page calls into for
authorization — see §7 and `docs/AUTH.md` §10.

## 6. Database design overview

Six models — `User`, `Course`, `Lesson`, `Enrollment`, `Session`,
`LoginAttempt` — with the relationships, constraints and indexes
described in full in `docs/DATABASE.md`, including the ER diagram. In
short: a `User` with role `INSTRUCTOR` teaches many `Course`s; a
`Course` has many ordered `Lesson`s; a `User` with role `STUDENT` has
many `Enrollment`s, each linking one student to one course with a
progress percentage; a `User` has many `Session`s (opaque-token login
sessions); `LoginAttempt` tracks brute-force lockout state keyed by
normalised email, independent of the `User` table (see `docs/AUTH.md`
§12 for why).

## 7. Example request flows

**Course retrieval** (unchanged from Day 1):

1. A browser requests `/`.
2. `src/app/(site)/page.tsx` (a Server Component) calls
   `getPublishedCourses()` from `src/server/services/course-service.ts`
   directly — no network hop, because it already runs on the server.
3. The service calls `courseRepository.findPublished()`, which issues
   one Prisma query joining `Course` to its `instructor` and `lessons`
   relations.
4. The service maps the Prisma result to a plain `CourseSummary` DTO —
   the `passwordHash` field is never selected, let alone serialized.
5. `page.tsx` renders the catalogue with that data.
6. A separate client can call `GET /api/courses`, a thin Route Handler
   that calls the exact same `getPublishedCourses()` service.

**Protected dashboard access** (Day 2):

1. A browser requests `/dashboard/learning` with a session cookie.
2. `proxy.ts` sees the cookie exists, sets `Cache-Control: no-store`,
   and lets the request through (it does not validate the cookie).
3. `src/app/(site)/dashboard/learning/page.tsx` calls
   `requireRole(Role.STUDENT)` (`src/server/auth/current-user.ts`),
   which reads the cookie, calls `validateSession` (a real database
   lookup by token digest), and redirects to `/login` or
   `/unauthorized` if that fails.
4. On success, the page calls
   `getEnrollmentsForStudent(user.id)` — `user.id` came from the
   verified session, never from a route param — and renders the
   result.

See `docs/AUTH.md` §2 for the full registration/login/session sequence
diagram.

## 8. Security considerations

Full detail in `docs/AUTH.md`; summarised here:

- **Password hashing**: `bcryptjs`, async-only, cost 11, per-password
  salt, a dummy-hash comparison for nonexistent accounts, and a hard
  rejection (not silent truncation) of passwords over bcrypt's 72-byte
  limit.
- **Sessions**: opaque 256-bit random tokens; only a keyed HMAC digest
  is stored server-side, never the raw token.
- **No secrets in the repository**: `.env` is git-ignored;
  `.env.example` documents every variable. `AUTH_SECRET` keys the
  session-token digest (§6 of `docs/AUTH.md`) — nothing else.
- **Output shaping**: both the course DTO and every session-derived
  `SafeUser` DTO are explicit allow-lists. `passwordHash` is excluded
  at the Prisma `select` level in every repository function except the
  one login path that needs it for verification
  (`findByEmailWithPasswordHash`) — not filtered out after the fact.
- **Role integrity beyond foreign keys**: a foreign key only guarantees
  `Course.instructorId` points at _some_ existing `User` row, not that
  the row has role `INSTRUCTOR`. Public registration can only ever
  create `STUDENT`/`INSTRUCTOR` accounts, by the shape of
  `RegisterInput["role"]`'s TypeScript type, not a runtime check (see
  `docs/AUTH.md` §3).
- **Authorization is checked in every protected page itself**
  (`requireUser`/`requireRole`), not only in a shared layout or in
  `proxy.ts` — see `docs/AUTH.md` §10 for why relying on just one of
  those isn't sufficient.
- **Ownership scoping at the data layer**: `getEnrollmentsForStudent`
  and `getCoursesForInstructor` take the authenticated user's id as a
  required parameter sourced only from the verified session — never a
  client-suppliable value — so they can't be made to return another
  user's data even by a caller that skipped its own authorization
  check.
- **Brute-force protection**: database-backed, 5-attempt/15-minute
  lockout keyed by normalised email, applied identically to accounts
  that don't exist (`docs/AUTH.md` §12).
- **CSRF**: all authentication mutations are Server Actions, which
  carry Next.js's built-in Origin-header verification (`docs/AUTH.md`
  §14).
- **Input validation**: Zod schemas validate every externally-supplied
  input (API query parameters, and now every auth form field) before
  it reaches a Prisma query, with explicit max-length bounds in
  addition to the obvious format checks.

## 9. Error-handling strategy

- The repository layer lets Prisma errors propagate (it has no business
  context to add).
- The service layer catches expected failure modes it can give meaning
  to (e.g. "no published courses yet") and returns typed results rather
  than throwing for normal empty states.
- The Route Handler (`/api/courses`) catches unexpected errors and
  returns a `500` with a generic JSON error body — it never leaks a
  stack trace or raw database error to the client.
- The homepage Server Component renders an explicit empty state when the
  course list is empty, and Next.js's `error.tsx` boundary handles
  unexpected rendering failures — the UI never silently falls back to
  hard-coded fake course data if the database read fails (see brief
  §11); a failed read surfaces as a visible error state.

## 10. Testing approach

- **Unit tests** (`tests/unit`): pure functions — DTO mapping, Zod
  schemas (including the Day 2 auth schemas), price/progress
  formatting, email normalisation, and async bcrypt hashing.
- **Integration tests** (`tests/integration`): service and repository
  functions against a real (temporary) SQLite database — not mocked —
  including the Day 1 constraint-violation cases and the full Day 2
  auth surface: registration (duplicate/concurrent-duplicate email),
  login/session lifecycle (expiry, revocation, replay-after-logout),
  the brute-force state machine (using an injectable clock, not a real
  15-minute wait), and ownership scoping for enrolments/courses.
- **End-to-end tests** (`tests/e2e`, Playwright): the homepage and the
  full auth flow (registration, login, logout, role-protected direct
  URL access, the back-forward-cache protection) in a real browser at
  mobile/desktop viewports, keyboard navigation, and a console-error
  check.
- Results and known limitations are recorded in `docs/QA_REPORT.md`
  rather than asserted here, since that file reflects what was actually
  run.

## 11. Architecture trade-offs

1. **Server Component calls the service directly instead of fetching its
   own API route.** This avoids a same-origin HTTP round trip for data
   the server already has local access to. The cost is that there are
   two entry points (`page.tsx` and the route handler) instead of one —
   mitigated by both calling the identical `course-service.ts` function,
   so there is only one place that contains query logic.
2. **SQLite over a client-server database for Day 1.** Trades
   production-grade concurrency for zero external setup. Documented
   migration path to Postgres in §13.
3. **Prisma 7's driver-adapter model.** Prisma 7 removed the `url` field
   from `datasource` blocks in `schema.prisma`; the connection string now
   lives in `prisma.config.ts` and `PrismaClient` is constructed with an
   explicit adapter (`@prisma/adapter-better-sqlite3`). This is more
   verbose than older Prisma versions but decouples the ORM from any one
   database driver — relevant when this project moves to Postgres.
4. **Enum-based `Category`/`Level` instead of a lookup table.** Chosen
   for Day 1 because the taxonomy is small, fixed, and benefits from
   database-level validation (see `docs/DATABASE.md`). If instructors
   need to define their own categories later, this becomes a `Category`
   model with a foreign key — documented as a known limitation, not
   silently worked around.

## 12. Day 3: course and lesson management architecture

Day 2's prediction in this section (`requireRole(Role.INSTRUCTOR)` as
the entry point, `instructorId`-scoped queries extending into an
ownership check) is exactly what Day 3 built on, plus one refinement
that only became apparent once ownership denial needed two different
answers (`docs/API.md` §6 has the full policy table):

- **`src/server/auth/course-authorization.ts`** is the single place
  that decides "can this actor see/manage this course" - `assertCanView`
  (draft concealment for non-owners) and `assertCanManageCourse`
  (ownership + the 404-vs-403 split). Every course and lesson service
  function calls through here; none re-implements the check.
- **Atomic ownership-scoped writes, not check-then-write**: a course
  update/delete is `prisma.course.updateMany({ where: { id,
instructorId } })` (admin bypasses the `instructorId` clause) with
  the affected-row count checked afterward - the write itself enforces
  ownership, not just an earlier read. See `docs/DATABASE.md` for why
  this matters and `tests/integration/course-ownership.test.ts` for the
  test that exercises the repository-level scoping directly.
- **Nested-resource authorization**: a lesson mutation resolves and
  authorizes its parent course first, then scopes the lesson write by
  `{ id: lessonId, courseId: course.id }` together - an owned course
  slug paired with another course's lesson id matches zero rows, not a
  successful edit of someone else's lesson.
- **REST, not just Server Actions, for the new surface**: Day 3 adds
  Next.js Route Handlers (`src/app/api/courses/...`) because the
  assignment specifically evaluates HTTP status codes, response
  consistency, and API documentation - but the instructor-facing UI's
  Server Actions (`src/app/(site)/dashboard/courses/actions.ts`) call
  the _exact same_ service functions the routes call, so there is one
  implementation of every business rule, not two. See `docs/API.md` for
  the full endpoint reference and the response-envelope/error-code
  conventions shared by all of them.
- **Publication visibility as a security rule**: `Course.status`
  gates every public read path at the service layer (`getCourseForActor`,
  `getLessonsForActor`), not in a page component - see `docs/DATABASE.md`
  "Day 3: publication state" for the migration and `docs/API.md` §7 for
  the policy itself.

## 13. Day 4: enrolment, dashboard and lesson-player architecture

Day 4 adds two new services (`enrollment-service.enrollInCourse`,
`completion-service.setLessonCompletion`) and extends a third
(`lesson-service`'s entitlement check), following the exact layering
Day 3 established - no new architectural pattern was introduced, the
existing one was applied to a new resource:

- **One progress function, called everywhere.**
  `src/server/services/progress.ts` is the single place
  `completed/total → percentage` is computed. The dashboard, the
  course-detail page, the lesson player, and every mutation's response
  all call it - there is no second, independently-maintained
  percentage anywhere that could disagree with it. See
  `docs/DATABASE.md` "Day 4: LessonCompletion and progress derivation".
- **Entitlement composition, not a new authorization system.**
  `hasFullLessonAccess`/`getLessonForLearner` extend §12's
  `assertCanView` the same way `assertCanManageCourse` did for
  ownership: visibility is always checked first and is never
  overridden by an enrolment. Full table: `docs/API.md` §10.
- **Idempotent writes via the same P2002-recognition pattern Day 3
  already needed for slug collisions.** Enrolment and completion both
  reuse `src/lib/db/unique-constraint.ts` (extracted from the
  single-purpose `isUniqueSlugConflict` in `course-service.ts`) to
  correctly recognise the better-sqlite3 driver adapter's actual error
  shape - the exact bug class a Day 3 post-review caught once already.
- **REST and Server Actions call the same services**, exactly as §12
  describes for courses/lessons:
  `POST /api/courses/[slug]/enroll` and the course-detail page's
  `enrollAction` both call `enrollInCourse`; the REST completion
  endpoint and the lesson player's `setCompletionAction` both call
  `setLessonCompletion`.
- **Batched, not per-course, progress queries on the dashboard.**
  `enrollmentRepository.findByStudent` plus one grouped
  `completionRepository.countGroupedByEnrollment` call compute every
  enrolled course's completed-lesson count in two queries total,
  regardless of how many courses the student is enrolled in - not one
  query per course.
- **Legacy data handled as a one-time, explicitly synthetic
  migration**, never a live fallback: see `docs/DATABASE.md`'s
  `SeedFixtureInit` section for why "zero completions" could not be
  used as the signal for whether backfill had already happened.

Full endpoint reference: `docs/API.md` §15-16. Database design and the
composite-foreign-key reasoning: `docs/DATABASE.md`.

## 14. Day 5: catalogue discovery architecture

- **One query contract, one service, two parsers.**
  `src/lib/course-filters.ts` defines `CourseDiscoveryQuery` and two
  functions that produce it: `parseApiCourseDiscoveryQuery` (strict -
  `GET /api/courses`) and `normalizeBrowserCourseDiscoveryQuery`
  (lenient - the homepage). Both feed the identical
  `searchPublishedCourses` service function
  (`src/server/services/course-service.ts`), which is the only thing
  that calls `courseRepository.searchPublished` - there is exactly one
  implementation of "what a filtered catalogue URL means," reused by
  both surfaces, matching §12's existing "the public API and the
  instructor UI call the same service" pattern.
- **Raw, parameterised SQL for exactly one thing: search.**
  Everything else (category/level/status filters, sorting, pagination)
  could use Prisma's query builder, but Prisma's `contains()` does not
  escape SQLite `LIKE` wildcards (verified empirically, not assumed -
  see `docs/API.md` "Search implementation"). Rather than splitting the
  query into "builder-generated conditions plus one raw fragment
  bolted on," the whole discovery query is one composed `Prisma.sql`
  statement, so there is a single representation of "the current
  filter," not two that could drift.
- **Server Components call the service directly.** The homepage
  (`src/features/courses/course-discovery.tsx`) never fetches its own
  `/api/courses` route over HTTP - same principle as §12's "avoid
  redundant endpoints," now also stated explicitly in the Day 5 brief.
- **One client component owns every interactive control.**
  `CatalogueControls` (search, category, level, sort, active-filter
  chips, reset) is the only client-side state in the discovery flow;
  pagination stays server-rendered `<Link>`s, since it needs no
  debouncing or race-condition handling. Centralising the interactive
  logic in one component is what makes the debounce-vs-navigation race
  conditions (docs/API.md-adjacent reasoning, in the component's own
  doc comment) tractable: there's one place that decides what "the
  next URL" is, always computed from the live URL at the moment of
  commit, never a value captured earlier in a stale closure.
- **BUSINESS category**: see `docs/DATABASE.md` "Day 5: BUSINESS
  category migration" for why this required a hand-authored migration
  rather than an ordinary `prisma migrate dev`.

## 15. Day 6: cover-image and administration architecture

**Media pipeline** (`src/server/media/`) is split into two single-
purpose modules, mirroring this project's existing repository/service
layering: `image-processing.ts` (pure validation/re-encoding, no
filesystem or database access) and `cover-storage.ts` (filesystem-only,
no validation logic). `course-cover-service.ts` composes them with the
existing course-authorization/repository layer - upload/replace/remove
each resolve ownership through the same `resolveCourseForWrite` every
other course write already uses, before any image decoding happens.

**Delivery is a plain Route Handler, not `next/image`** - the built-in
optimiser sits behind a shared cache with no concept of this route's
per-request draft/published authorisation decision; see
`docs/UPLOADS.md` for the full reasoning. `CourseCoverImage`
(`src/components/courses/course-cover-image.tsx`) is the single display
component every surface imports, so this choice is made once, not
re-derived per page.

**Admin enforcement mirrors the existing course-ownership model**: the
admin course actions (`src/app/(site)/admin/courses/actions.ts`)
explicitly `requireRole(Role.ADMIN)` before calling the same
`setCoursePublication`/`deleteCourse` services the instructor dashboard
uses - there is deliberately no second, parallel admin-only
implementation of course mutations to keep in sync. Role changes
(`src/server/services/admin-service.ts`) are new, Day-6-only logic with
no Day 1-5 analogue; see `docs/ADMIN.md` for the full guard sequence.

**Sharp is a direct, explicit dependency** (it was already present
transitively via Next.js's own image tooling) at the exact version
verified compatible with this project's Node runtime - never relied
upon as an undeclared transitive package that could disappear on a
future `npm install`.

**Cover upload on both the creation and editor forms, one service
layer underneath both**: `CourseCoverField` (creation form) and
`CourseCoverUpload` (editor) are two different components for two
genuinely different situations - a course that doesn't exist yet
(choose-and-preview only) versus one that may already have a cover
(the full replace/remove interface) - but both ultimately write
through the same `course-cover-service.ts` functions, never a second
validation/storage implementation. `createCourseAction` validates and
fully decodes an optional cover via `processUploadedCoverImage`
**before** calling `createCourse`, so a decode failure never creates a
course; `attachProcessedCoverToNewCourse` then does the actual disk
write and persistence once the course row exists, reusing
`updateCoverIfCurrentKeyMatches` (see below) rather than a third,
differently-guarded update path.

**Cover-replacement writes are conditioned on the expected current
`coverKey`, not just scoped by ownership** - an independent review
after the initial Day 6 submission identified that an unconditional,
ownership-only update let two concurrent replacements of the same
course permanently orphan the losing request's own newly-written file
(both read the same starting key before either wrote; the loser's own
cleanup step only ever targeted that shared old key, never its own new
one). `courseRepository.updateCoverIfCurrentKeyMatches` adds the
expected current key to the update's `WHERE` clause, so the losing
write affects zero rows and its own file is cleaned up immediately -
see `docs/UPLOADS.md` "File replacement, removal, and database
consistency" and `tests/integration/course-cover-service.test.ts`.

**Cover delivery is always `private, no-store`, never a long-lived
public cache entry** - the same review flagged that an earlier
`public, max-age=31536000, immutable` policy for published covers
conflated an immutable storage _key_ (safe - a replacement always
mints a new one) with immutable _access_ (not safe - the same key's
public accessibility can change via unpublish without a new key being
minted). See `docs/UPLOADS.md` "Controlled image delivery."

**Admin role changes run as one `prisma.$transaction`, not a sequence
of independent queries** - the same review identified that the actor
re-check, relationship checks, role update, and session revocation
being separate round trips left two gaps: a relationship check could
go stale against a concurrent course creation/enrolment, and a thrown
error between the role update and session revocation could leave the
two out of sync. See `docs/ADMIN.md` "Role-transition policy" and
`tests/integration/admin-role-service.test.ts` ("transactional
atomicity").

## 16. Future scalability considerations

- **SQLite → PostgreSQL**: swap `datasource { provider = "sqlite" }` for
  `"postgresql"`, replace the `@prisma/adapter-better-sqlite3` adapter
  with `@prisma/adapter-pg` (or a direct `url` once Postgres support
  stabilises for the chosen adapter), and regenerate migrations against
  the new provider — SQLite-specific type affinities (e.g. `DATETIME`
  stored as text) are already modelled through Prisma's own scalar types
  (`DateTime`, `Int`), so the schema itself does not need to change,
  only the provider and generated SQL dialect. CHECK constraints written
  as raw SQL in the migration (see `docs/DATABASE.md`) use standard SQL
  syntax that Postgres also accepts unmodified.
- **Category taxonomy**: if categories become user-managed, promote the
  `Category` enum to a `Category` model and add a foreign key from
  `Course` — a straightforward additive migration.
- **Pagination**: `getPublishedCourses()` currently returns the full
  catalogue, acceptable at six courses; the service function is the only
  place a `take`/`cursor` parameter would need to be added later.
- **Caching**: the homepage is dynamically rendered per request today
  (see `docs/QA_REPORT.md` for the verified caching behaviour); an ISR
  `revalidate` window can be added once content changes become
  infrequent enough to benefit from it.
- **Cover-image storage**: `uploads/course-covers/` is a local
  filesystem directory, not persistent across an ephemeral/serverless
  deployment target (`docs/UPLOADS.md`). A real deployment needs either
  a mounted persistent volume or migrating `cover-storage.ts` to an
  object store (S3-compatible, etc.) - the module's
  write/read/delete interface is small and already isolated behind
  `course-cover-service.ts`, so this would not require touching the
  validation pipeline or any calling code.
