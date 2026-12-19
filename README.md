<p align="center">
  <img src="public/brand/wordmark.svg" alt="StudyNest" height="48" />
</p>

<p align="center"><em>Make room for what you want to learn.</em></p>

StudyNest is a learning platform for discovering courses in development,
design and data science. This is the **Day 1** build of a 12-week
internship project: a database-driven homepage on top of a relational
schema built for students, instructors, courses and lessons.

![StudyNest homepage](docs/screenshots/home-desktop.png)

## Features implemented (Day 1)

- A relational database (User, Course, Lesson, Enrollment) with real
  migrations, documented constraints, and verified integrity checks —
  see [`docs/DATABASE.md`](docs/DATABASE.md).
- Deterministic, idempotent seed data: 2 instructors, 6 students, 6
  courses across 3 categories, 27 lessons, 16 enrolments.
- A responsive homepage that reads courses from the database through a
  shared server-side service — the same function backs both the
  rendered page and the public API.
- A public `GET /api/courses` endpoint with category/level filtering.
- Category/level filtering on the homepage via real URL navigation (no
  client-side faking).
- An original brand identity, color system (contrast-checked), and a
  signature motion composition — see
  [`docs/DESIGN_SYSTEM.md`](docs/DESIGN_SYSTEM.md).
- Unit, integration and Playwright end-to-end tests; a GitHub Actions CI
  workflow running all of them on every push.

Not implemented yet — see [Day 1 scope and limitations](#day-1-scope-and-limitations).

## Technology stack

| Layer            | Choice                                                     |
| ---------------- | ---------------------------------------------------------- |
| Framework        | Next.js (App Router), React, TypeScript (strict)           |
| Styling          | Tailwind CSS v4                                            |
| Motion           | `motion` (Framer Motion's successor package)               |
| Database         | SQLite via Prisma ORM 7 (`@prisma/adapter-better-sqlite3`) |
| Validation       | Zod                                                        |
| Password hashing | bcryptjs (reserved for Day 2 authentication)               |
| Testing          | Vitest (unit/integration), Playwright (e2e)                |
| Tooling          | ESLint, Prettier, GitHub Actions                           |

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
npm run db:migrate:deploy
npm run db:seed
npm run dev
```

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
DATABASE_URL="file:./prisma/dev.db"   # required today
APP_URL="http://localhost:3000"       # required today
AUTH_SECRET="..."                     # reserved for Day 2 — not read yet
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

### `GET /api/courses`

Returns published courses. Optional query parameters:

| Parameter  | Values                                  |
| ---------- | --------------------------------------- |
| `category` | `DEVELOPMENT`, `DESIGN`, `DATA_SCIENCE` |
| `level`    | `BEGINNER`, `INTERMEDIATE`, `ADVANCED`  |

```bash
curl http://localhost:3000/api/courses
curl "http://localhost:3000/api/courses?category=DESIGN&level=BEGINNER"
```

Returns `{ "courses": [...] }`, where each course has `title`, `slug`,
`description`, `category`, `level`, `priceCents`, `instructorName`,
`lessonCount`, `createdAt`. Invalid filter values return `400`.
Password hashes and other sensitive `User` fields are never included —
verified in `tests/integration/course-service.test.ts`.

## Testing

```bash
npm run lint          # ESLint
npm run format:check  # Prettier
npm run typecheck     # tsc --noEmit
npm run test          # Vitest: unit + integration (real, disposable SQLite databases)
npm run test:e2e      # Playwright: Desktop Chrome + Mobile Safari against the production build
```

Actual results from the most recent run of every command above —
including the required duplicate-enrolment/duplicate-slug/invalid-progress
rejection tests and a live database-write verification — are recorded in
[`docs/QA_REPORT.md`](docs/QA_REPORT.md).

## Architecture

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full product
overview, technology justification, request-flow diagram, security
considerations, and Day 2 readiness notes. See
[`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) for coding conventions.

## Day 1 scope and limitations

Implemented: database schema + migrations, seed data, the course
service/API, and a database-driven homepage.

**Not implemented** — and nothing fakes them: user registration, login,
sessions, course enrolment actions, payments, or an instructor/admin
dashboard. The homepage is read-only and anonymous.

## Planned Day 2 development

Registration, authenticated sessions, and role-protected pages — built
on the `User.passwordHash`/`User.role` columns and `AUTH_SECRET`
placeholder already in place (see `docs/ARCHITECTURE.md` §12).

## Credits

Built with [Next.js](https://nextjs.org), [Prisma](https://www.prisma.io),
[Tailwind CSS](https://tailwindcss.com), and [Motion](https://motion.dev).
Typefaces: [Manrope](https://fonts.google.com/specimen/Manrope) and
[DM Sans](https://fonts.google.com/specimen/DM+Sans) (Google Fonts, Open
Font License). All people, course content, and sample records are
fictional.

**Project maintainer:** Muhammad Tilal Shahzad Gill
