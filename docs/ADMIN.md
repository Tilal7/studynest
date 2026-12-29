# Administration (Day 6)

The administrative workspace's scope, enforcement model, and policies.
See `docs/API.md` for exact endpoint contracts and
`docs/QA_REPORT.md` for verification evidence.

## Surfaces

| Route            | Purpose                                                                                                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/admin`         | Overview: database-backed counts only - users by role, courses by publication status/category, lessons, enrolments. No fake revenue, growth rates, or activity metrics.             |
| `/admin/users`   | Every user's name, email, role, and joined date, with an inline role-change control per row.                                                                                        |
| `/admin/courses` | Every course (including drafts) with a cover thumbnail, owning instructor, category, status, lesson/enrolment counts, last-updated timestamp, and publish/unpublish/delete actions. |

All three require `requireRole(Role.ADMIN)` directly in the page
component - not a shared layout guard, not client-side navigation
hiding, consistent with this project's established protected-route
policy (`docs/AUTH.md`).

## Server-side enforcement

Every admin mutation re-checks the actor's role **at the mutation
boundary**, not just at page load:

- `PATCH /api/admin/users/[userId]/role` re-reads `getCurrentUser()`
  and rejects with 403 unless the session's current role is `ADMIN`.
- `changeUserRole` (`src/server/services/admin-service.ts`) separately
  re-reads the actor's **database** role via
  `adminRepository.getCurrentRole(actor.id)` before doing anything else
  - closing the window where an admin's own privileges were revoked by
    someone else moments earlier in the same request burst.
- The admin course actions
  (`src/app/(site)/admin/courses/actions.ts`) call
  `requireRole(Role.ADMIN)` explicitly, even though the underlying
  `setCoursePublication`/`deleteCourse` services already permit an
  owning instructor via `assertCanManageCourse`'s ownership fallback -
  that fallback must never let an instructor reach the admin-only
  action surface just because they happen to own the course named in
  the request. The admin route only ever succeeds for an actual
  administrator.

A confirmation dialog (native `confirm()`, matching this project's
existing `ConfirmSubmitButton` pattern) is a UX courtesy, never an
authorisation mechanism - every check above is enforced server-side
regardless of what the client displayed.

## Role-transition policy

Implemented in `changeUserRole`, **inside a single
`prisma.$transaction`** - every read and write below runs against the
same transaction client, not as separate round trips. An earlier
version of this guard sequence ran each step as its own query: the
relationship checks (step 4) could read "0 courses" and then lose a
race to a course created in the gap before the role actually changed,
and a thrown error between the role update and the session-revocation
call (see "Session handling" below) could leave the two out of sync -
a role changed with its revocation silently lost. Wrapping the whole sequence in one
transaction closes both: SQLite's effectively single-writer model
(already relied on elsewhere in this project - lesson-position append,
brute-force lockout) means a concurrent write touching the same rows
blocks until this transaction commits or rolls back, and any error
anywhere in the sequence rolls back everything that ran before it,
including an already-applied role update. Verified in
`tests/integration/admin-role-service.test.ts` ("transactional
atomicity" describe block): a simulated failure during session
revocation rolls the role update back too; a course created for an
instructor while their own demotion is in flight never leaves them
demoted while still owning it; and concurrent requests against the
same target never corrupt the final row, in either ordering. The
sequence, in order:

1. **Self-demotion is always blocked.** An administrator can never
   change their own role through this path, regardless of the
   requested role. Their own row in `/admin/users` shows a fixed label
   instead of a role control.
2. **The target user must exist**, and the request body is validated
   by a `.strict()` Zod schema - an unexpected field is rejected, never
   silently dropped.
3. **A no-op (requested role equals current role) succeeds
   immediately** without writing to the database or revoking any
   session - see "Session handling" below for why this matters.
4. **Relationship policy (conservative)**: an `INSTRUCTOR` who still
   owns at least one course cannot be moved to a different role; a
   `STUDENT` with at least one enrolment cannot be moved to a different
   role. Both return a `409` naming the actual blocking count. This
   project does not cascade-delete course or learner history just to
   permit a role change - an instructor's courses (or a student's
   enrolments) must be reassigned/removed first, through the existing,
   unrelated course-management flows.
5. **The platform can never lose its last administrator.** Demoting an
   `ADMIN` runs through `adminRepository.demoteAdminIfNotLast` - a
   single atomic SQL statement
   (`UPDATE ... WHERE role='ADMIN' AND (SELECT COUNT(*) FROM users
WHERE role='ADMIN') > 1`), not a separate "count, then write" pair
   of queries. That separation would leave a real race window where two
   concurrent requests could each see "2 admins, safe to proceed" and
   jointly leave zero - the single-statement form closes it. Verified
   directly in `tests/integration/admin-role-service.test.ts`,
   including a genuine concurrent-reciprocal-demotion test
   (`Promise.allSettled` on two admins each trying to demote the other).
6. **Every other transition** is a scoped update guarded by the
   expected current role (`setRoleIfCurrently`) - a role that changed
   concurrently since step 1 read it is a `409` conflict, never a
   silent overwrite.

Public registration cannot create an `ADMIN` account (the schema only
accepts `STUDENT`/`INSTRUCTOR` - see `src/lib/auth/schemas.ts`); the
only way to grant administrator access is an existing administrator
promoting an eligible account through this exact, guarded path.

## Session handling after role changes

The existing session-validation design (`docs/AUTH.md`) already re-
joins the live `users` row on every request
(`sessionRepository.findByTokenHash`), so a role change takes effect on
the affected user's very next authenticated request regardless. On top
of that existing guarantee, a **genuine** role change additionally
revokes every one of the target's existing `Session` rows **inside the
same `prisma.$transaction` as the role update itself** (not a separate
call after it), forcing a clean re-login rather than letting a demoted
user continue browsing on their old cookie at all - and guaranteeing
the two either both commit or both roll back together, so a role
change can never persist with its revocation silently lost to an
unrelated error. A **no-op** change
(requested role equals current role) does **not** revoke sessions -
there is nothing to protect against, and revoking on every request
regardless of whether anything changed would be needless friction.

Verified directly: `tests/integration/admin-role-service.test.ts`
confirms a no-op leaves an existing session row intact, and a genuine
change deletes it.

## Account-deletion scope

**General user-account deletion is not implemented in this
administration interface**, by deliberate scope decision - the Day 6
brief requires protecting against self-demotion/accidental lockout, not
a full account-deletion feature. There is no
`DELETE /api/admin/users/[userId]` route. Course deletion (a mandatory
Day 6 requirement, unrelated to user accounts) is implemented and
described below.

## Course actions

`/admin/courses` reuses the exact same `setCoursePublication`/
`deleteCourse` service functions the instructor dashboard uses - there
is no second, parallel, less-validated implementation of publish/
unpublish/delete for administrators. The only difference is the
explicit `requireRole(Role.ADMIN)` check described above, and that an
administrator can act on **any** instructor's course, not only their
own.

Deletion requires a native-dialog confirmation that names the actual
course and discloses its real consequences - its lesson count, its
enrolment count, and that this removes its cover image and the
students' completion history for it (the existing Day 1/4 cascading-
delete relational rule, unchanged by Day 6). After a successful
deletion, the course is gone from the admin listing, the owning
instructor's "My Courses", the public catalogue, the student dashboard,
its public detail/learning routes, and its cover-image route - verified
directly in `tests/e2e/admin-and-covers.spec.ts`.

## Audit-friendly timestamps and status attribution

`Course.updatedAt` remains the single authoritative "last modified"
timestamp (Prisma's `@updatedAt`, unchanged) - it updates on course-
detail edits, cover replacement/removal, and publication transitions.
Lesson changes do **not** touch their parent course's `updatedAt` -
only direct course-row writes do; this is a deliberate, documented
choice, not an oversight.

A **last publication-status change** is additionally recorded on the
course itself: `statusChangedAt` and `statusChangedById` (a nullable
FK to `User`, `onDelete: SetNull` so it can never cascade a user
deletion). Both the instructor and administrator publish/unpublish
paths write this through the exact same `setCoursePublication` service
call, from the verified session's user id - never from client input.
This is a **last-change marker**, explicitly not a complete audit
trail: no history of every prior change is kept, and no historical
entry is fabricated for courses that existed before this feature
shipped (their `statusChangedAt`/`statusChangedById` are simply `null`
until the next real status change).
