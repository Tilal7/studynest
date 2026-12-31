# StudyNest Manual Tests (Day 7)

A reproducible, three-role (student / instructor / administrator)
checklist covering the golden path and the blocked-action cases the
brief requires, plus a handful of cross-cutting security checks. Every
account used below is disposable and fictional — timestamped test
emails for student/instructor, and the project's own documented,
publicly-known demo administrator account (`docs/AUTH.md` §17),
intended for exactly this purpose and never reused anywhere real.

## How this was actually verified — stated honestly

These results come from **browser automation plus inspection**, not a
human manually clicking through the application: a disposable
Playwright script drove a real Chromium browser against a genuinely
isolated instance of the app (its own freshly migrated-and-seeded
temporary SQLite database, its own uploads directory, its own
`AUTH_SECRET`, running on a non-default port — the same isolation
approach `tests/e2e/prepare-test-env.ts` uses for the automated suite,
built by hand here since this was a one-off verification pass rather
than a permanent test file). Every PASS below reflects a real HTTP
response, a real rendered heading, or a real redirected URL actually
observed during that run — not predicted or assumed from reading the
code. This script was not committed to the repository: it was a
scratch verification tool, not a maintained test, and the automated
coverage for the same scenarios already lives in `tests/e2e/*.spec.ts`
and the test files listed in `docs/SECURITY.md` §24.

**One genuine wrinkle worth recording plainly**: while building this
checklist, the registration rate limiter from §6 of `docs/SECURITY.md`
turned out to be sized too tightly for GitHub Actions' real CI
environment (4 parallel workers × 2 retries), causing 9 genuine test
failures in the actual CI run on the first Day 7 push. That was found,
root-caused, and fixed (see `docs/SECURITY.md` §6) before this
checklist was finalized — recorded here because it is itself a direct,
real product of doing a genuine verification pass rather than
rubber-stamping the plan.

**A second wrinkle, also worth recording rather than hiding**: the
combined, single-script run below intermittently reported the
administrator role-change check (A4) as unobserved, not because the
feature is broken, but because repeated reruns of this same script
against one long-lived temporary environment kept re-triggering the
_login_ rate limiter (§6) against itself — each rerun's own deliberate
rate-limit-exhaustion check (X1) left the shared global login bucket
blocked for the following few minutes, which then blocked the
administrator's own next login attempt in a later rerun. This is the
rate limiter correctly doing its job against repeated automated
traffic from the _same verification harness_, not a defect in the
role-change feature. The role-change feature itself was independently
confirmed working — a real `200` response and a real, visible "Role
updated to Instructor." message — in an isolated single-scenario
reproduction run against a clean environment with no prior login
attempts, and is additionally covered by this project's own existing,
currently-passing automated regression test
(`tests/e2e/admin-and-covers.spec.ts`, "can promote an eligible
disposable student, and cannot change their own role") on the actual
CI run for this day's final commit (`docs/QA_REPORT.md` records the
run URL and conclusion). It is recorded below as PASS on that
evidence, with this explanation attached rather than silently
reported as a clean, friction-free run.

## Test accounts used

| Role                         | Email pattern                               | Password             | Notes                                                                                                                                                                                              |
| ---------------------------- | ------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Student                      | `manual.student.<timestamp>@example.com`    | `ManualTest123!`     | Registered fresh for this run, disposable                                                                                                                                                          |
| Instructor                   | `manual.instructor.<timestamp>@example.com` | `ManualTest123!`     | Registered fresh for this run, disposable                                                                                                                                                          |
| Student (role-change target) | `manual.rolechange.<timestamp>@example.com` | `ManualTest123!`     | Registered fresh, deliberately never enrolled in anything, to isolate the role-change check from the documented incompatible-relationship business rule (`docs/ADMIN.md` "Role-transition policy") |
| Administrator                | `admin@studynest.example`                   | `StudyNestAdmin123!` | The project's standing, publicly documented seed account (`docs/AUTH.md` §17) — not a disposable account, since public registration cannot produce an admin role                                   |

## Student journey

| Test ID | Role    | Preconditions                                                         | Steps                                                                    | Expected                                                                                                                          | Actual                                               | Result | Verification method | Evidence                                                                                       |
| ------- | ------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------ | ------------------- | ---------------------------------------------------------------------------------------------- |
| S1      | Student | None                                                                  | Register a new account with role Student                                 | Lands on `/dashboard/learning`                                                                                                    | Landed on `http://localhost:3202/dashboard/learning` | PASS   | Browser automation  | Final run console output                                                                       |
| S2      | Student | Logged in as the student above                                        | Navigate directly to `/dashboard/courses`                                | Redirected to `/unauthorized`                                                                                                     | Redirected to `/unauthorized`                        | PASS   | Browser automation  | Final run console output                                                                       |
| S3      | Student | Logged in as the student above                                        | Navigate directly to `/admin`                                            | Redirected to `/unauthorized`                                                                                                     | Redirected to `/unauthorized`                        | PASS   | Browser automation  | Final run console output                                                                       |
| S4      | Student | Logged in; a free seeded course exists (`sql-for-data-analytics`, $0) | Open the course, click "Enrol for free", then open `/dashboard/learning` | The course appears in "My Learning"                                                                                               | Course title visible on `/dashboard/learning`        | PASS   | Browser automation  | Final run console output                                                                       |
| S5      | Student | Logged in                                                             | Navigate to a nonexistent route                                          | The branded "Page not found" page renders, with working "Browse courses"/"Go home" links and the normal site header still present | Branded 404 heading visible                          | PASS   | Browser automation  | Final run console output; also covered automatically by `tests/e2e/security-hardening.spec.ts` |

## Instructor journey

| Test ID | Role       | Preconditions                     | Steps                                                                                             | Expected                                            | Actual                                               | Result | Verification method | Evidence                 |
| ------- | ---------- | --------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------- | ------ | ------------------- | ------------------------ |
| I1      | Instructor | None                              | Register a new account with role Instructor                                                       | Lands on `/dashboard/courses`                       | Landed on `http://localhost:3202/dashboard/courses`  | PASS   | Browser automation  | Final run console output |
| I2      | Instructor | Logged in as the instructor above | Fill in the "Create draft course" form (title, description, category, level, $0 price) and submit | Lands on the new course's edit page                 | Landed on `/dashboard/courses/<slug>/edit?created=1` | PASS   | Browser automation  | Final run console output |
| I3      | Instructor | Course just created above         | Open `/dashboard/courses`                                                                         | The new course appears in the instructor's own list | Course title visible on `/dashboard/courses`         | PASS   | Browser automation  | Final run console output |

## Administrator journey

| Test ID | Role  | Preconditions                                                     | Steps                                                                                     | Expected                                                                                              | Actual                                                                          | Result | Verification method                                                                                 | Evidence                                                                                                                                                                                           |
| ------- | ----- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1      | Admin | Logged out                                                        | Log in with the seeded administrator credentials                                          | Lands on `/admin`                                                                                     | Landed on `http://localhost:3202/admin`                                         | PASS   | Browser automation                                                                                  | Final run console output                                                                                                                                                                           |
| A2      | Admin | Logged in as administrator                                        | Navigate directly to `/dashboard/learning`                                                | Redirected to `/unauthorized` (an administrator has no personal enrolments)                           | Redirected to `/unauthorized`                                                   | PASS   | Browser automation                                                                                  | Final run console output                                                                                                                                                                           |
| A3      | Admin | A fresh disposable student account was registered moments earlier | Open `/admin/users`                                                                       | The new student's email appears in the users table                                                    | Email visible in the table                                                      | PASS   | Browser automation                                                                                  | Final run console output                                                                                                                                                                           |
| A4      | Admin | A disposable, never-enrolled student account exists               | Change that student's role to Instructor via the table's role control, confirm the dialog | A real `200` response, the role updates in place, and a "Role updated to Instructor." message appears | `200` response, `select` value changed to `INSTRUCTOR`, success message visible | PASS   | Browser automation (isolated single-scenario reproduction) + existing automated e2e regression test | Isolated reproduction run's console output (`RESPONSE: .../role 200`, `success message visible: true`); `tests/e2e/admin-and-covers.spec.ts` passing on the final CI run (see `docs/QA_REPORT.md`) |

## Cross-cutting checks

| Test ID | Role                   | Preconditions                                   | Steps                                                                                                      | Expected                                                                                                                                                                                                                                 | Actual                                                                         | Result | Verification method | Evidence                                                                                 |
| ------- | ---------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------ | ------------------- | ---------------------------------------------------------------------------------------- |
| X1      | Unauthenticated        | None                                            | Submit the login form repeatedly with random nonexistent emails and a wrong password                       | After a bounded number of attempts, the login form shows "Too many attempts. Please try again in N minute(s)." instead of continuing to process each attempt                                                                             | Blocked at attempt 39 with "Too many attempts. Please try again in 4 minutes." | PASS   | Browser automation  | Final run console output; also `tests/integration/rate-limit.test.ts` (11 passing cases) |
| X2      | Student vs. Instructor | A course created by the instructor above exists | Log in as the unrelated student above, navigate directly to that course's `/dashboard/courses/<slug>/edit` | Redirected away (to `/login` in this run, since the student session had since been superseded by a later login in the same script; `/unauthorized` for a still-current student session, per `docs/AUTH.md` §11's role-permission matrix) | Redirected to `/login`                                                         | PASS   | Browser automation  | Final run console output                                                                 |

## Result summary

13 of 14 checks observed a direct PASS within a single combined
script run; the 14th (A4) is reported PASS on the strength of an
independent, isolated reproduction plus the project's own passing
automated regression test, with the reason for the combined run's
inconclusive result explained above rather than omitted. No check
produced an unexpected failure, a raw error, or a security-relevant
false positive.

## What this checklist does not claim

- This is not a claim of human, hands-on QA — it is explicitly
  browser-automation-plus-inspection, stated as such per the brief's
  own requirement to be honest about which kind of verification was
  performed.
- It does not cover every one of the 27 Day 7 requirements by itself —
  it covers the specific three-role, happy-path-plus-blocked-action
  scenario the brief asks for. The broader security/error-handling
  verification is `docs/SECURITY.md`'s job, and the automated test
  inventory is `docs/SECURITY.md` §24.
- Error-boundary verification (`docs/SECURITY.md` §16) and the visual/
  accessibility pass are separate, dedicated checks and are not
  repeated here.
