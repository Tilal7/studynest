# StudyNest Database Design

Schema source: [`prisma/schema.prisma`](../prisma/schema.prisma).
Migrations:
[`prisma/migrations/20261219151932_init/migration.sql`](../prisma/migrations/20261219151932_init/migration.sql)
(Day 1 — User/Course/Lesson/Enrollment) and
[`prisma/migrations/20261220062514_add_auth_sessions/migration.sql`](../prisma/migrations/20261220062514_add_auth_sessions/migration.sql)
(Day 2 — Session/LoginAttempt, purely additive). See
[`docs/AUTH.md`](AUTH.md) for the authentication design these two new
models support.

## Entity-relationship diagram

```mermaid
erDiagram
    USER ||--o{ COURSE : "teaches (instructor)"
    USER ||--o{ ENROLLMENT : "enrols as (student)"
    USER ||--o{ SESSION : "has"
    COURSE ||--o{ LESSON : "contains"
    COURSE ||--o{ ENROLLMENT : "has"

    USER {
        string id PK
        string name
        string email UK
        string passwordHash
        enum role
        datetime createdAt
        datetime updatedAt
    }

    COURSE {
        string id PK
        string title
        string slug UK
        string description
        enum category
        enum level
        int priceCents
        string instructorId FK
        datetime createdAt
        datetime updatedAt
    }

    LESSON {
        string id PK
        string title
        string content
        string videoUrl "nullable"
        int position
        string courseId FK
        datetime createdAt
        datetime updatedAt
    }

    ENROLLMENT {
        string id PK
        string studentId FK
        string courseId FK
        datetime enrolledAt
        int progress
        datetime updatedAt
    }

    SESSION {
        string id PK
        string tokenHash UK
        string userId FK
        datetime createdAt
        datetime expiresAt
    }

    LOGIN_ATTEMPT {
        string id PK
        string identifier UK
        int failedAttempts
        datetime lockedUntil "nullable"
        datetime updatedAt
    }
```

`LoginAttempt` has no relationship arrow to `User` by design — it's
keyed by the raw, normalised email string, not a user id, specifically
so the same throttling applies to login attempts against emails with
no matching account at all (see `docs/AUTH.md` §12).

## Relationships and cardinality

- **User (instructor) → Course**: one-to-many. One `User` with role
  `INSTRUCTOR` teaches zero or more `Course`s. `Course.instructorId` is
  required — every course must have exactly one instructor.
- **Course → Lesson**: one-to-many. A `Lesson` always belongs to exactly
  one `Course` (`courseId` is required, not nullable).
- **User (student) ↔ Course, via Enrollment**: many-to-many, resolved
  through the `Enrollment` join table, which also carries the
  per-enrolment `progress` percentage and `enrolledAt` timestamp —
  attributes that belong to the relationship itself, not to either side.
- **User → Session**: one-to-many. A user can hold several concurrent
  sessions (e.g. logged in on two devices) — logging in again does not
  invalidate a previous session (see `docs/AUTH.md` §8).

## Primary keys

All models use a `String` primary key with `@default(cuid())` rather
than an auto-incrementing integer. Reasoning: course/user identifiers
are exposed in API responses and (eventually) URLs; CUIDs avoid leaking
a sequential record count and don't collide across environments the way
reset auto-increment counters can during repeated seeding.

## Unique constraints

| Constraint                           | Column(s)                          | Why                                                                                                                                                                                                                                                              |
| ------------------------------------ | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users_email_key`                    | `User.email`                       | One account per email address. Email is normalised (trimmed + lower-cased) in the application layer before every write and lookup — see "Known ORM/database limitations" below for why this isn't enforced as a case-insensitive constraint at the SQLite level. |
| `courses_slug_key`                   | `Course.slug`                      | Slugs are used for canonical course URLs; two courses can't share one.                                                                                                                                                                                           |
| `lessons_courseId_position_key`      | `Lesson.(courseId, position)`      | Prevents two lessons in the _same_ course from claiming the same position, while allowing position `1` to exist independently in every other course.                                                                                                             |
| `enrollments_studentId_courseId_key` | `Enrollment.(studentId, courseId)` | A student can enrol in a given course at most once — re-enrolling should update the existing row's progress, not create a second one.                                                                                                                            |
| `sessions_tokenHash_key`             | `Session.tokenHash`                | Required for the session lookup to work at all — this is the column `validateSession` queries by. Also means two sessions can never coincidentally share a digest.                                                                                               |
| `login_attempts_identifier_key`      | `LoginAttempt.identifier`          | One throttling row per normalised email — `checkLockout`/`recordFailure` upsert against this.                                                                                                                                                                    |

## Indexes

| Index                      | Column(s)             | Reasoning                                                                                                                                                                                                                                                            |
| -------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `courses_instructorId_idx` | `Course.instructorId` | Supports "all courses by this instructor" without a full table scan. Not already covered by a unique index.                                                                                                                                                          |
| `courses_category_idx`     | `Course.category`     | The homepage catalogue filters/groups by category (four categories across 21 seeded courses as of Day 5 - see "Day 5: BUSINESS category migration" below - and the index pays for itself as the catalogue grows further).                                            |
| `courses_level_idx`        | `Course.level`        | Supports level-based filtering for the same reason.                                                                                                                                                                                                                  |
| `enrollments_courseId_idx` | `Enrollment.courseId` | The composite unique index on `(studentId, courseId)` has `studentId` as its leading column, so it cannot efficiently serve "all enrolments for this course" lookups (e.g. computing a course's enrolment count) — this index covers that access pattern explicitly. |
| `sessions_userId_idx`      | `Session.userId`      | Supports "all sessions for this user" (a future "log out everywhere" feature) without a table scan.                                                                                                                                                                  |
| `sessions_expiresAt_idx`   | `Session.expiresAt`   | Supports the expired-session cleanup sweep (`WHERE expiresAt <= now`), which would otherwise scan every session row on every login.                                                                                                                                  |

**Indexes deliberately _not_ added**, to avoid redundancy explicitly
called out in the brief:

- No separate index on `Lesson.courseId` — the composite unique index
  `(courseId, position)` already has `courseId` as its leading column,
  so "all lessons for this course, in order" is served by that index
  directly.
- No separate index on `Enrollment.studentId` — same reasoning as above,
  the composite unique index's leading column already serves "all
  enrolments for this student."
- No separate index on `User.email`, `Course.slug`, `Session.tokenHash`,
  or `LoginAttempt.identifier` beyond their unique constraints — a
  unique constraint _is_ an index; adding another one would duplicate
  it.

## Required vs optional fields

Every field is required (`NOT NULL`) except `Lesson.videoUrl`, which is
genuinely optional — a lesson can be text/content-only with no attached
video.

## Money representation

`Course.priceCents` is an `Int` storing **USD minor units (cents)**,
e.g. `4999` = $49.99. Integer minor units avoid the rounding and
equality-comparison problems that come from storing currency as a
floating-point `Float`/`Double`. There is a single currency (USD) for
Day 1; a multi-currency future would add a `currency` column rather than
changing this representation.

## Progress representation

`Enrollment.progress` is an `Int` from `0` to `100` inclusive,
representing a whole-number percentage. A `CHECK` constraint (below)
enforces the range at the database level.

**Day 4 update:** this column is now **legacy-only** - retained purely
for historical/migration display (see "Day 4: legacy progress
migration" below) and never written to or read from by any Day 4 code
path. Current progress is always derived at read time from
`LessonCompletion` rows; see "Day 4: LessonCompletion and progress
derivation" below for why, and `docs/API.md` §10/§16 for how this is
applied consistently across the dashboard, course page, and player.

## Deletion and update behaviour

| Relation                     | On delete  | Reasoning                                                                                                                                                                                                              |
| ---------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Course.instructor → User`   | `RESTRICT` | Deleting an instructor who still has courses would either orphan those courses or silently delete them; `RESTRICT` forces an explicit decision (reassign or delete the courses first) instead of a surprising cascade. |
| `Lesson.course → Course`     | `CASCADE`  | A lesson has no meaning outside its course — deleting the course should delete its lessons.                                                                                                                            |
| `Enrollment.student → User`  | `CASCADE`  | An enrolment record is meaningless without the student it belongs to.                                                                                                                                                  |
| `Enrollment.course → Course` | `CASCADE`  | Same reasoning: an enrolment can't outlive the course it enrols into.                                                                                                                                                  |
| `Session.user → User`        | `CASCADE`  | A session with no user to belong to is meaningless.                                                                                                                                                                    |

All foreign keys use `ON UPDATE CASCADE` (Prisma's default), which only
matters if a primary key value itself were ever changed — not expected
for CUID primary keys, but harmless to leave in place.

## Known ORM / database limitations and how they're addressed

These are cases where Prisma's schema language or SQLite's type system
cannot express a constraint directly, so it is enforced elsewhere —
documented here rather than silently worked around:

1. **Role integrity is not enforced by foreign keys.**
   `Course.instructorId` references `User.id`, but nothing in a foreign
   key constraint says that user must have `role = INSTRUCTOR` — the FK
   is satisfied by _any_ existing user row, student or admin included.
   Same for `Enrollment.studentId` and `role = STUDENT`. **Addressed at
   the service layer**: `src/server/services/course-service.ts` and the
   enrolment-creation path validate the referenced user's role before
   writing, and the seed script only ever links instructors to courses
   and students to enrolments.
2. **Prisma enums on SQLite are plain `TEXT` columns**, not a native
   enum type (unlike PostgreSQL, where Prisma generates a real `ENUM`).
   SQLite would otherwise happily accept `role = 'NOT_A_ROLE'`.
   **Addressed with hand-added `CHECK` constraints** in the migration
   SQL (`users_role_check`, `courses_category_check`,
   `courses_level_check`) restricting each column to its enum's exact
   values — Prisma's schema language doesn't expose a way to generate
   these automatically for SQLite, so they were added by editing the
   generated migration file (see "Verification" below for proof they
   work).
3. **No native `CHECK` support in `schema.prisma` itself.** Non-negative
   price, 0–100 progress, and non-negative lesson position are business
   rules that SQLite's SQL dialect supports via `CHECK`, but Prisma's
   schema language has no attribute for it. **Addressed the same way**:
   `courses_priceCents_check`, `enrollments_progress_check`, and
   `lessons_position_check` were added directly to the migration SQL.
   Zod schemas in the service layer provide a second, earlier line of
   defence so invalid writes are rejected with a clear validation error
   before they ever reach the database.
4. **Case-insensitive email uniqueness.** SQLite's default `UNIQUE`
   constraint on a `TEXT` column is case-sensitive, so `a@x.com` and
   `A@x.com` would be treated as different values. Rather than relying
   on a `COLLATE NOCASE` index (which would make the behaviour depend on
   a SQLite-specific feature not guaranteed to carry over cleanly to
   PostgreSQL), **email is normalised (trimmed, lower-cased) in the
   application layer** before every write and lookup, so the existing
   case-sensitive unique constraint is sufficient in practice. Day 2
   centralises this in one function, `normalizeEmail()`
   (`src/lib/auth/normalize-email.ts`), used identically by
   registration, login, user lookup, login-attempt tracking, and the
   seed script — see `docs/AUTH.md` §12 for why using three slightly
   different implementations would have been a real bug risk.
5. **Session/LoginAttempt enum-like and range constraints.** Same
   pattern as #2/#3: `sessions_expiresAt_check` (`expiresAt >
createdAt`) and `login_attempts_failedAttempts_check`
   (`failedAttempts >= 0`) were hand-added to the Day 2 migration SQL
   for the same reason — SQLite doesn't get these from Prisma's schema
   language alone.

## Verification performed

All of the following were tested directly against the migrated SQLite
database (see `docs/QA_REPORT.md` for the exact commands and output):

- Inserting a course with a non-existent `instructorId` → rejected
  (foreign key constraint).
- Inserting a course with a negative `priceCents` → rejected (`CHECK`).
- Inserting a course with an invalid `category` value → rejected
  (`CHECK`).
- Inserting an enrolment with `progress = 150` → rejected (`CHECK`).
- Inserting a second enrolment for the same `(studentId, courseId)` pair
  → rejected (unique constraint).
- Inserting a second course with an already-used `slug` → rejected
  (unique constraint).
- Inserting a second lesson at an already-used `(courseId, position)` →
  rejected (unique constraint).
- Deleting a `User` who still teaches a `Course` → rejected (`RESTRICT`).
- Deleting a `Course` → its `Lesson`s and `Enrollment`s are removed
  automatically (`CASCADE`), verified by row counts before/after.
- Day 2, applying the `add_auth_sessions` migration to the existing Day 1
  database preserves every Day 1 row and constraint unchanged (verified
  by comparing table counts and `sqlite_master` schema text before and
  after — see `docs/QA_REPORT.md`).
- Inserting a `Session` with `expiresAt` not after `createdAt` →
  rejected (`CHECK`).
- Inserting a `Session` with a non-existent `userId` → rejected (foreign
  key constraint).
- Inserting a `LoginAttempt` with a negative `failedAttempts` → rejected
  (`CHECK`).

## Seed data summary

See `docs/QA_REPORT.md` for the actual record counts produced by the
most recent `npm run db:seed` run. Target shape (per the brief):
2 instructors, 6 students, 6 courses across 3 categories, 3–5 lessons
per course, 10+ enrolments with varied progress.

## Day 3: publication state

[`prisma/migrations/20261223132414_add_course_publication_state/migration.sql`](../prisma/migrations/20261223132414_add_course_publication_state/migration.sql)
adds `Course.status` (`DRAFT` | `PUBLISHED`, `@default(DRAFT)`) and
`Course.publishedAt` (nullable), plus `@@index([status])` - every
public-facing read filters on this column first.

**Why the migration needed hand-editing, not just a schema change.**
Generating this migration with `--create-only` and reading the SQL
before applying it (the same discipline as the Day 2 Session/
LoginAttempt migration) showed Prisma chose a full table rebuild
(`RedefineTables`: create `new_courses`, copy rows, drop the old table,
rename) rather than a plain `ALTER TABLE ADD COLUMN` - and the
regenerated `CREATE TABLE` **did not include the three hand-written
Day 1 CHECK constraints** (`courses_priceCents_check`,
`courses_category_check`, `courses_level_check`), since those aren't
expressible in `schema.prisma` and Prisma has no way to know they
existed. Left as generated, this migration would have silently dropped
them. Fixed by hand-adding all three back into the new table
definition, plus a new `courses_status_check CHECK (status IN
('DRAFT','PUBLISHED'))` for the added column, consistent with how
every other enum-shaped column in this schema is constrained.

**The backfill is historical, not an ongoing default.** Every row that
existed before this migration ran was created under the pre-Day-3
schema, where "a course row exists" meant "it's publicly visible" - so
the migration includes one explicit statement,
`UPDATE "courses" SET "status" = 'PUBLISHED', "publishedAt" = "createdAt"`,
run once, immediately after the rebuilt table is populated. The
column's own `DEFAULT 'DRAFT'` governs every row inserted after that
point - new courses start as drafts, full stop. This is why "existing
Day 1 courses stay visible" and "new courses are drafts" are both true
without contradicting each other.

**Verified empirically, not just by reading the SQL** (isolated
database copies, never the active `dev.db` - see
`docs/QA_REPORT.md` for the actual commands and output):

1. Fresh migration from an empty database - all three migrations apply
   cleanly; the resulting `courses` table's `CREATE TABLE` SQL (read
   directly via `better-sqlite3`, not assumed) includes all four CHECK
   constraints.
2. The same migration applied to a **copy** of the real, populated Day
   2 database (91 users, 55 sessions, 12 login-attempt rows, 6 courses,
   27 lessons, 16 enrolments at the time of the test) - every row count
   identical before and after, all 6 Day 1 courses backfilled to
   `PUBLISHED` with `publishedAt = createdAt`, lesson ordering byte-for-
   byte unchanged, and both the pre-existing `priceCents >= 0` check and
   the new `status` check still actively reject bad writes (tested with
   a direct bad `UPDATE`, not just schema inspection).

## Atomic lesson reordering

`Lesson.position` keeps its Day 1 `@@unique([courseId, position])`
constraint unchanged. Reordering a course's lessons
(`lessonRepository.reorderWithinCourse`,
`src/server/repositories/lesson-repository.ts`) is a single Prisma
`$transaction` with two phases:

1. **Temporary positions**: every lesson in the course moves to
   `currentMax + 1 + i`, strictly above every position already in use.
2. **Final positions**: every lesson is assigned its real `1..N`
   position, in the submitted order.

Because the temporary range is entirely above the course's current
maximum and the final range is entirely at or below it, no single-row
update in either phase can ever collide with another row's position -
the unique constraint is never at risk of being tripped mid-reorder,
regardless of how many lessons are involved or what order the
individual `UPDATE` statements execute in.

Before either phase runs, the transaction re-reads the course's actual
current lessons and re-validates that the submitted id list is an
**exact** set match (no duplicates, nothing missing, nothing foreign) -
inside the same transaction the write happens in, not as a separate
check beforehand. A mismatch throws, which rolls back the entire
transaction - there is no partial reorder. See `docs/API.md` "PATCH
.../lessons/reorder" and
`tests/integration/lesson-management.test.ts` for the swap/reverse/
duplicate/missing/foreign-id/rollback test coverage.

## Concurrent lesson creation

The same `@@unique([courseId, position])` constraint that makes
reordering non-trivial also makes plain lesson _creation_ non-trivial
under concurrency: appending a lesson means reading the course's
current maximum position and inserting at `max + 1`. Doing that as two
separate steps (`lessonRepository.findByCourse` then a bare
`prisma.lesson.create`, an earlier version of this code) lets two
concurrent "add lesson" requests for the _same_ course both read the
same maximum and both attempt to insert the same next position - the
second hits the unique constraint as a raw, unhandled error.

`lessonRepository.createAppended` (`src/server/repositories/lesson-repository.ts`)
wraps the read and the insert in one `prisma.$transaction`, the same
pattern `login-attempt-repository.ts`'s brute-force lockout already
relies on and is tested against: SQLite's busy-timeout queues the
second transaction behind the first rather than interleaving them, so
the second request's read of "current maximum" only happens once the
first has fully committed and always sees the lesson it just added.
Verified with 8 concurrent append requests against the same course
(`tests/integration/lesson-management.test.ts`, "concurrent lesson
creation on the same course never assigns a duplicate position") - all
8 succeed with 8 distinct, sequential positions, confirmed both from
each call's own return value and from a fresh read afterward.

## Seed-script reseed safety

Rerunning `npm run db:seed` must never undo something an instructor or
student actually did through the app. Beyond the existing
create-if-missing treatment for `User` and `Course` rows, two further
refinements (added after an independent review caught both):

- **Lessons are seeded only when their course is brand new in that
  run**, not per-lesson-position on every rerun. An earlier version
  checked each `(courseId, position)` individually and created
  whichever were missing - which meant deleting a seeded lesson through
  the instructor UI, then rerunning the seed, silently recreated it.
  Scoping lesson creation to "this course was just created by this
  very call" means an existing course's lessons - including one an
  instructor has since deleted - are never touched again.
- **Enrolments are create-if-missing, not upserted.** The previous
  `upsert` reset a student's `progress` back to the fixture value on
  every rerun, even after it had genuinely changed. Verified in
  `tests/integration/seed-idempotency.test.ts`, which runs the real
  `prisma/seed.ts` script twice (via `execSync`, the same pattern
  `applyMigrations` uses for real migrations) against an isolated
  database, deleting a seeded lesson and changing an enrolment's
  progress in between, and asserts both survive the second run
  untouched.

## Day 4: LessonCompletion and progress derivation

`LessonCompletion` is the single authoritative record of a student's
per-lesson progress - one row per (enrolment, lesson) pair that has
been marked complete.

```prisma
model LessonCompletion {
  id           String   @id @default(cuid())
  enrollmentId String
  lessonId     String
  courseId     String
  completedAt  DateTime @default(now())

  enrollment Enrollment @relation(fields: [enrollmentId, courseId], references: [id, courseId], onDelete: Cascade)
  lesson     Lesson     @relation(fields: [lessonId, courseId], references: [id, courseId], onDelete: Cascade)

  @@unique([enrollmentId, lessonId])
}
```

**The cross-course consistency problem.** A completion must never pair
a lesson from one course with an enrolment in a _different_ course.
SQLite/Prisma cannot express a single foreign key that spans a joined
relationship ("this lesson's `courseId` must equal this enrolment's
`courseId`") directly. The chosen design closes this at the **database
level**, not just the service layer, using composite foreign keys:

- `courseId` is **denormalised** onto `LessonCompletion` from both
  sides.
- `Lesson` and `Enrollment` each gained an additional
  `@@unique([id, courseId])` index (alongside their existing primary
  keys) - a composite foreign key needs the _referenced_ column pair
  declared unique together, which a lone `@id` doesn't provide.
- `LessonCompletion` declares **two** composite foreign keys:
  `(lessonId, courseId) → Lesson(id, courseId)` and
  `(enrollmentId, courseId) → Enrollment(id, courseId)`.

By transitivity, both foreign keys constrain the _same_ `courseId`
column: the database physically cannot store a row where the lesson's
real course and the enrolment's real course disagree, because any
mismatch violates one of the two FKs. This holds **even if a future
code path forgets to call the service layer** - proven directly in
`tests/integration/lesson-completion-integrity.test.ts`, which writes
through Prisma Client with no authorization/service code involved at
all and confirms: a valid same-course completion succeeds; a duplicate
`(enrollmentId, lessonId)` is rejected; a cross-course completion is
rejected by the foreign key regardless of which course's id is claimed
in `courseId`; deleting a lesson, an enrolment, or a whole course
cascades cleanly with zero orphaned completion rows.

**Why read-time derivation, not a maintained counter.** Progress is
computed fresh on every read - `round(completedLessonCount /
totalLessonCount * 100)`, clamped to `[0, 100]`, `0` for a course with
no lessons (`src/server/services/progress.ts`) - rather than cached in
a column and incremented/decremented. A maintained counter is a second
source of truth that can drift from the `LessonCompletion` rows
(a missed update on lesson delete, a race between two writers); at this
project's scale, one `COUNT()` plus the course's lesson count is cheap
enough that the correctness guarantee of "there is only ever one real
answer" outweighs the marginal cost of recomputing it. The same
function is called by the dashboard, the course-detail page, and the
lesson player - never three independent calculations that could
disagree.

## Day 4: legacy progress migration and seed-fixture initialisation

The Day 1-3 `Enrollment.progress` column holds only an aggregate
percentage for pre-existing seeded enrolments - there is no historical
record of _which_ lessons were actually completed, and it is
**impossible to reconstruct that from a percentage alone**. The seed
script's backfill is therefore explicitly a **synthetic fixture
initialisation for the known, fictional demo dataset** - never a claim
of recovered historical activity: it marks the first
`round(progress / 100 * lessonCount)` lessons (by position) complete
for each seeded enrolment.

This must happen **exactly once per enrolment, ever** - including
across every future `npm run db:seed` rerun. The naive signal "this
enrolment currently has zero completions, so it must never have been
initialised" is unsafe: a student (or a reviewer testing the unmark
flow) can legitimately clear every completion and return to 0%, and
that intentional state must survive a reseed untouched, not be quietly
restored. `SeedFixtureInit` is a dedicated, persistent marker for this:

```prisma
model SeedFixtureInit {
  id            String   @id @default(cuid())
  enrollmentId  String   @unique
  initializedAt DateTime @default(now())
}
```

`initializeFixtureCompletionsOnce` (`prisma/seed.ts`) creates the
marker row **first**, inside the same transaction as any resulting
`LessonCompletion` inserts. If the marker already exists, that create
throws immediately and the whole transaction - marker and completions
alike - rolls back; there is no window where completions are written
without the marker, or vice versa. This is a pure seed-script
bookkeeping model, not a domain relation - it has no foreign key onto
`Enrollment`, so deleting an enrolment (e.g. in a test that recreates
one from scratch) leaves a harmless orphaned marker row rather than
needing a cascade.

Required regression, proven in
`tests/integration/seed-fixture-init.test.ts`: seed once, confirm a
fictional enrolment received its synthetic completions, delete **all**
of that enrolment's `LessonCompletion` rows, rerun the real seed
script, and confirm progress remains at zero - the backfill is not
restored. A second test confirms a genuinely new fixture enrolment
(recreated with a fresh id) still receives its intended initial
completions normally.

## Day 5: BUSINESS category migration

`Category` gained a fourth value, `BUSINESS`. Unlike adding an enum
_value_ in Postgres, SQLite has no native enum type here at all -
`courses.category` is a plain `TEXT` column, and the Day 1 migration
hand-wrote a `CHECK ("category" IN ('DEVELOPMENT', 'DESIGN',
'DATA_SCIENCE'))` constraint to enforce it at the database level (see
"Known ORM / database limitations" above). Prisma has no representation
for a hand-written `CHECK` constraint, so editing the `Category` enum
in `schema.prisma` alone produces **zero schema drift** for `prisma
migrate diff` to detect - nothing for it to generate a migration from.
This is exactly the trap the Day 5 brief warned about.

The migration (`20261227101008_add_business_category`) is therefore
**hand-authored**, following the identical `RedefineTables` pattern
Prisma itself already generated once for this same table, in
`20261223132414_add_course_publication_state` (SQLite's only way to
change a `CHECK` constraint is to rebuild the table): create a
`new_courses` table with the expanded constraint, `INSERT INTO
new_courses SELECT ... FROM courses` (copying every row's `id`
verbatim), `DROP TABLE courses`, rename `new_courses` back to
`courses`, recreate every index. `PRAGMA foreign_keys=OFF` for the
duration of the rebuild means the transient `DROP TABLE` does not
cascade-delete `Lesson`/`Enrollment`/`LessonCompletion` rows that
reference `courses.id` - none of those tables are touched, and since
every row's `id` is copied unchanged, their foreign keys still resolve
correctly the instant the rebuild completes.

Verified directly (`tests/integration/category-expansion.test.ts`,
run against the actual applied migration files, not a model of them):

- Every pre-existing category value (`DEVELOPMENT`, `DESIGN`,
  `DATA_SCIENCE`) is still accepted, unchanged.
- The new `BUSINESS` value is accepted.
- An unsupported category value is still rejected.
- The pre-existing `priceCents >= 0`, `level`, and `status` `CHECK`
  constraints, and the `slug` unique index, all still work exactly as
  before.
- `PRAGMA foreign_key_check` reports zero violations after the
  migration and after inserting fixture rows under every category.
- The Day 4 `LessonCompletion` cross-course composite-FK guarantee
  (a completion's lesson and enrolment must belong to the same course)
  still holds through this schema change - a cross-course insert is
  still rejected.

Also verified: a fresh migration run (empty database) and an upgrade
run against a full copy of the actual populated development database
both apply cleanly, with every pre-existing row, id, and relationship
intact (manually confirmed row counts before/after while developing
this migration; the automated regression above is what's enforced on
every CI run going forward).

Every category-dependent consumer - `categoryMeta`/`categoryOptions`
(`src/lib/category-meta.ts`), the category icon
(`src/components/courses/category-icon.tsx`), the header/mobile nav
links, the instructor create/edit course forms, and the admin
category breakdown (already a dynamic `groupBy`, needing no code
change) - was updated or confirmed to already handle a fourth value
generically rather than enumerating three by hand.

## Day 6: cover metadata and status attribution

Adds to `Course`: `coverKey` (unique, nullable), `coverWidth`,
`coverHeight` (both nullable, `CHECK (... IS NULL OR ... > 0)`), and
`statusChangedAt`/`statusChangedById` (nullable, the latter a FK to
`User` with `onDelete: SetNull`). Migration
`20261228182116_add_course_cover_and_status_attribution`.

Introducing the `statusChangedBy` relation forces a table rebuild
(SQLite cannot add a FOREIGN KEY-constrained column via a plain
`ALTER TABLE ADD COLUMN` the way it can add other nullable columns) -
same `RedefineTables` pattern as the Day 3 and Day 5 migrations before
it. **Critical, and specifically checked for**: Prisma's own
auto-generated version of this migration (via `prisma migrate dev
--create-only`) silently dropped all four pre-existing hand-written
`CHECK` constraints (`priceCents >= 0`, the category allowlist, the
level allowlist, the status allowlist) - schema.prisma has no
representation for them, so Prisma's diff engine only reproduces what
it knows about. The committed migration is hand-edited to restore every
one of them verbatim, plus two new, analogous constraints for
`coverWidth`/`coverHeight`. Verified:

- Fresh migration (empty database) and an upgrade run against a full
  copy of the actual populated development database both apply
  cleanly.
- `PRAGMA foreign_key_check` reports zero violations after the
  migration.
- Every existing `id`, slug, instructor ownership, publication state,
  and timestamp survives the rebuild unchanged (row counts and spot-
  checked values compared before/after).
- All four category values, all three levels, the price/status
  CHECKs, the slug unique index, and the Day 4
  `LessonCompletion` composite-FK cross-course guarantee all still
  hold through this schema change.
- A negative `coverWidth`/`coverHeight` and an invalid `category` are
  both still rejected at the database level (direct `INSERT` attempts
  against the real migrated database, not just application-layer
  validation).

`coverKey` doubles as its own cache-busting version: replacing a cover
always writes a brand-new key, so a previously-issued image URL can
never resolve to different bytes later. `statusChangedAt`/
`statusChangedById` are a **last-change marker**, not a full audit
trail - no historical entry is fabricated for courses that existed
before this feature shipped (both fields are simply `null` until the
next real publication-status change). See `docs/UPLOADS.md` and
`docs/ADMIN.md` for the full feature documentation.
