# StudyNest Architecture

## 1. Product overview

StudyNest is a digital learning platform where students discover courses,
track progress through structured lessons, and instructors publish
curricula for others to follow. Day 1 focuses on the foundation: a
relational schema that models students, instructors, courses and lessons,
and a database-driven homepage that proves the stack is wired correctly
end to end. There is no authentication, payment or dashboard yet — those
are deliberately out of scope until the architecture that supports them
(see §12) is in place. The guiding idea, "make room for what you want to
learn," shapes the homepage around discovery rather than account
management or marketing.

## 2. Product scope and user roles

Three roles are modelled in the database today, though only one is
exercised by the UI on Day 1:

| Role         | Day 1          | Future                                 |
| ------------ | -------------- | -------------------------------------- |
| `STUDENT`    | Seed data only | Registers, enrols, tracks progress     |
| `INSTRUCTOR` | Seed data only | Authenticates, manages courses/lessons |
| `ADMIN`      | Seed data only | Platform oversight                     |

The public homepage is anonymous and read-only: it lists courses sourced
from the database. No login, enrolment or payment flow exists yet, and
none is faked — see §12 for what Day 2 adds on top of this schema.

## 3. Technology stack and justification

| Choice                                         | Reason                                                                                                                                                                                                                                                          |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Next.js (App Router) + React**               | Server Components let the homepage query the database directly on the server with no client-side fetch waterfall, while still allowing isolated client components for motion/interaction. One framework covers routing, the API route, and rendering.           |
| **TypeScript (strict)**                        | Course/lesson/enrolment shapes cross several boundaries (DB → service → API → UI); strict types catch mismatches at compile time rather than in production.                                                                                                     |
| **Tailwind CSS v4**                            | Utility classes keep the design system (tokens, spacing, type scale) colocated with markup instead of drifting across separate stylesheet files, and v4's CSS-based `@theme` config maps cleanly onto the brand tokens in `docs/DESIGN_SYSTEM.md`.              |
| **Prisma ORM 7**                               | Typed query client generated from a single schema file, plus a real migration history — directly satisfies the Day 1 requirement for reproducible migrations rather than ad-hoc SQL. Prisma 7 moved SQLite connections to driver adapters (see §11 trade-offs). |
| **SQLite (`better-sqlite3` adapter)**          | Zero external services for an evaluator to configure — `npm install && npm run db:migrate:deploy && npm run db:seed` is enough. A single committed schema with standard SQL types keeps the Postgres migration path (§13) mechanical.                           |
| **Zod**                                        | Validates shapes Prisma's type system can't enforce at the database layer — e.g. rejecting a negative price or an out-of-range progress value before it reaches a service function, and validating API query parameters.                                        |
| **bcryptjs**                                   | Pure-JS password hashing with no native build step, needed because the `User` model stores `passwordHash` now even though no registration flow writes to it until Day 2. Chosen over native `bcrypt` so `npm install` doesn't require a C++ toolchain.          |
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
    Browser["Browser"] -->|"GET /"| Page["Server Component\nsrc/app/page.tsx"]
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

## 5. Folder organisation

```
src/
├── app/                  # Routes (App Router): pages + API route handlers
│   ├── api/courses/      # GET /api/courses
│   ├── layout.tsx
│   └── page.tsx          # Homepage (Server Component)
├── components/
│   ├── layout/           # Nav, footer, page chrome
│   ├── courses/          # Course card, catalogue grid, filter controls
│   ├── motion/           # Reusable motion primitives (reveal, stagger)
│   └── ui/               # Generic, content-agnostic primitives (badge, button)
├── features/
│   └── courses/          # Feature-level composition: wires components + data together
├── lib/                  # Cross-cutting utilities (Prisma client, formatting, cn())
├── server/
│   ├── repositories/     # Direct Prisma queries, one file per model
│   └── services/         # Business rules + validation on top of repositories
├── types/                # Shared TypeScript types/DTOs used across layers
└── styles/               # Design tokens (if not fully covered by globals.css)
```

Presentation (`components`, `features`) never imports Prisma directly;
it only calls `server/services`, which is the sole caller of
`server/repositories`. This keeps database access server-side (required
since SQLite file access cannot happen in the browser) and gives Day 2 a
single seam to add authorization checks without touching components.

## 6. Database design overview

Four models — `User`, `Course`, `Lesson`, `Enrollment` — with the
relationships, constraints and indexes described in full in
`docs/DATABASE.md`, including the ER diagram. In short: a `User` with role
`INSTRUCTOR` teaches many `Course`s; a `Course` has many ordered `Lesson`s;
a `User` with role `STUDENT` has many `Enrollment`s, each linking one
student to one course with a progress percentage.

## 7. Example request flow: course retrieval

1. A browser requests `/`.
2. `src/app/page.tsx` (a Server Component) calls
   `getPublishedCourses()` from `src/server/services/course-service.ts`
   directly — no network hop, because it already runs on the server.
3. The service calls `courseRepository.findAllWithInstructor()`, which
   issues one Prisma query joining `Course` to its `instructor` and
   `lessons` relations.
4. The service maps the Prisma result to a plain `CourseSummary` DTO
   (title, slug, category, level, instructor name, lesson count, price)
   — the `passwordHash` field is never selected, let alone serialized.
5. `page.tsx` renders the catalogue with that data.
6. A separate client (or the same browser, later) can call
   `GET /api/courses`, which is a thin Route Handler that calls the exact
   same `getPublishedCourses()` service and returns it as JSON.

## 8. Security considerations

- **Password hashing**: `bcryptjs` with a per-password salt; the schema
  stores only `passwordHash`, never a plaintext password. No Day 1 code
  path writes to this field yet, but the column and hashing dependency
  are in place so Day 2 doesn't require a migration.
- **No secrets in the repository**: `.env` is git-ignored; `.env.example`
  documents every variable with placeholder values. `AUTH_SECRET` is
  explicitly marked "reserved for Day 2" so nobody mistakes the
  placeholder for a real secret.
- **Output shaping**: the course DTO is an explicit allow-list of fields
  (title, slug, category, level, price, instructor name, lesson count).
  Nothing from `User` beyond `name` is ever exposed, and `passwordHash`
  is excluded at the Prisma `select` level, not filtered out after the
  fact — so a future field added to `User` doesn't leak by default.
- **Role integrity beyond foreign keys**: a foreign key only guarantees
  `Course.instructorId` points at _some_ existing `User` row, not that
  the row has role `INSTRUCTOR`. Role checks happen in the service layer
  before any write (see `docs/DATABASE.md` §"Known ORM limitations").
- **Input validation**: Zod schemas validate any externally-supplied
  input (e.g. category/level query parameters on `/api/courses`) before
  it reaches a Prisma query, rejecting malformed values with a 400
  rather than letting them reach the database layer.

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
  schemas, price/progress formatting.
- **Integration tests** (`tests/integration`): service and repository
  functions against a real (temporary) SQLite database — not mocked —
  including the constraint-violation cases (duplicate enrolment,
  duplicate slug, out-of-range progress) described in `docs/DATABASE.md`.
- **End-to-end tests** (`tests/e2e`, Playwright): the homepage in a real
  browser at mobile/tablet/desktop viewports, keyboard navigation, and a
  console-error check.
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

## 12. Day 2 authentication readiness

The schema already carries what authentication needs:

- `User.passwordHash` and `User.role` exist and are populated by seed
  data with real bcrypt hashes (see `docs/DATABASE.md`), so Day 2 can
  implement login against real rows without a schema migration.
- `AUTH_SECRET` is reserved in `.env.example` with a placeholder that is
  explicitly documented as unsafe to use as-is.
- The `server/services` layer is the natural place to add a session
  check; because components never call `server/repositories` directly,
  adding "require role X" to a service function protects every caller
  at once.
- No route currently assumes a logged-in user, so there is nothing to
  retrofit — Day 2 adds new protected routes rather than changing
  existing ones.

## 13. Future scalability considerations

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
