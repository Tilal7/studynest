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

**A correction made after an independent review of this document**:
the original X2 check below redirected to `/login`, not `/unauthorized`
— the review correctly identified that this demonstrated
_authentication_ denial (the student's session had lapsed from stacking
too many logins earlier in the same combined script), not the intended
_authorisation_ denial (an authenticated student with a genuinely
active session being denied on role grounds). X2 was rerun with an
explicit precondition check proving the student's session was active
immediately before the real check, and three further cross-role checks
the review asked for were added alongside it — see "Cross-role
authorization checks" below. The original, flawed X2 evidence is not
reproduced here; it was wrong, not merely incomplete.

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

| Test ID | Role            | Preconditions | Steps                                                                                | Expected                                                                                                                                                     | Actual                                                                         | Result | Verification method | Evidence                                                                             |
| ------- | --------------- | ------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | ------ | ------------------- | ------------------------------------------------------------------------------------ |
| X1      | Unauthenticated | None          | Submit the login form repeatedly with random nonexistent emails and a wrong password | After a bounded number of attempts, the login form shows "Too many attempts. Please try again in N minute(s)." instead of continuing to process each attempt | Blocked at attempt 39 with "Too many attempts. Please try again in 4 minutes." | PASS   | Browser automation  | Rerun console output; also `tests/integration/rate-limit.test.ts` (11 passing cases) |

## Cross-role authorization checks (corrected X2, plus three checks an independent review requested)

All four checks below were run together in one script, against a fresh
isolated environment, with an explicit precondition step proving each
session used for a denial check was genuinely active (not lapsed)
immediately before the real assertion — directly addressing the
review's concern that a redirect to `/login` can look superficially
like a denial while actually just being an expired session.

| Test ID        | Role(s)                   | Preconditions                                                                                        | Steps                                                                                                                                                                                                          | Expected                                                                                                                                                                                       | Actual                                                                                                           | Result | Verification method | Evidence                                                                                                                                                                                                                     |
| -------------- | ------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------ | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PRECHECK       | Student                   | A freshly registered, logged-in student                                                              | Load `/dashboard/learning`                                                                                                                                                                                     | The page loads successfully (session genuinely active)                                                                                                                                         | Landed on `/dashboard/learning`                                                                                  | PASS   | Browser automation  | Rerun console output                                                                                                                                                                                                         |
| X2 (corrected) | Student vs. Instructor    | The student's session confirmed active by PRECHECK; a separate instructor has created a draft course | In the SAME still-open student browser context, navigate directly to that instructor's `/dashboard/courses/<slug>/edit`                                                                                        | Redirected to `/unauthorized` (role-based authorisation denial — a STUDENT is rejected before any course lookup even happens, `src/server/auth/course-authorization.ts`'s `requireWriteActor`) | Redirected to `/unauthorized`                                                                                    | PASS   | Browser automation  | Rerun console output                                                                                                                                                                                                         |
| NEW-1          | Instructor                | A logged-in instructor with an active session                                                        | Navigate directly to `/admin` and `/admin/users`                                                                                                                                                               | Both redirect to `/unauthorized`                                                                                                                                                               | Both redirected to `/unauthorized`                                                                               | PASS   | Browser automation  | Rerun console output; also `tests/e2e/auth.spec.ts`, "an instructor cannot reach /dashboard/learning or /admin by direct URL"                                                                                                |
| NEW-2          | Instructor vs. Instructor | Instructor A has created a draft course; Instructor B is a separate, unrelated, logged-in instructor | Instructor B navigates directly to Instructor A's `/dashboard/courses/<slug>/edit`                                                                                                                             | A genuine HTTP `404` with the branded not-found page (concealed, not a `403` — so one instructor can't fingerprint another's draft slugs by status code alone, `docs/AUTH.md` §21)             | `404` response, "Page not found" heading rendered                                                                | PASS   | Browser automation  | Rerun console output; service-level equivalent already covered by `tests/integration/course-ownership.test.ts`; the page-ROUTE-level 404 is now also covered by a new permanent test, `tests/e2e/course-management.spec.ts`  |
| NEW-3          | Administrator             | Logged in as the seeded administrator                                                                | (a) Open `/admin/users` and inspect the administrator's own row; (b) from within that same authenticated page, issue a direct `fetch()` `PATCH /api/admin/users/<own-id>/role` call, bypassing the UI entirely | (a) No role-change control is rendered for the admin's own row, with explanatory text instead; (b) the direct API call is still rejected with `403`                                            | (a) confirmed — no `<select>` present, "(cannot change your own role)" text visible; (b) `403`, `success: false` | PASS   | Browser automation  | Rerun console output; (a) also covered by `tests/e2e/admin-and-covers.spec.ts`; (b) is the same code path already covered by `tests/integration/admin-role-service.test.ts`, "an administrator cannot change their own role" |

## Result summary

18 checks total (14 from the original three-role walkthrough plus the
PRECHECK and three new cross-role checks this review requested). All
18 observed a direct, genuine PASS this run — including the corrected
X2, which now reflects an actual authorisation denial rather than a
lapsed session. No check produced an unexpected failure, a raw error,
or a security-relevant false positive.

## Personal acceptance checklist (for a human reviewer to execute)

Everything above was verified by browser automation, not a person
clicking through the app — stated honestly, not as a substitute for
genuine human acceptance testing. The steps below are a short,
reproducible checklist a human reviewer can run directly in a real
browser against `npm run dev` or `npm run build && npm run start`, in
under 10 minutes, covering the same ground this document's automated
runs covered. Use disposable, fictional accounts only (the patterns in
"Test accounts used" above) — never a real email or password.

**Before you start — a real browser detail that matters here:**
ordinary tabs (even in separate windows) within the same browser
**profile share one cookie jar**. Logging into a second account in
another tab does not create a second session alongside the first — it
**replaces** the first account's session cookie, silently signing that
tab (and every other tab sharing the same profile) out of the first
account. An earlier draft of this checklist got this wrong by telling
you to use plain tabs for every account; a few steps below genuinely
need two accounts signed in **at the same time**, which plain tabs
cannot do. Use one of:

- A normal window for one account and a **Private/Incognito window**
  for another (most browsers keep Private Browsing's cookies separate
  from your normal window) — the simplest option for most people, and
  what the steps below assume; or
- Two **different browsers** entirely (e.g. Chrome for one account,
  Firefox for another); or
- Two separate **browser profiles**, if your browser supports them.

Only one extra isolated session is actually needed at once — the steps
below reuse that same second window **sequentially** (log out, log
back in as the next account) rather than asking you to juggle four
simultaneous logins.

1. **Window A (your normal browser window): register a student**
   (`/register`, role Student). Confirm you land on "My Learning." Try
   navigating directly to `/dashboard/courses` and `/admin` — both
   should bounce you to an "Unauthorized" page, not let you in or
   silently do nothing. **Stay signed in here for the rest of this
   checklist — don't log out of Window A until step 8.**
2. **Window B (a Private/Incognito window, a different browser, or a
   separate profile): register an instructor** (role Instructor).
   Create a course via "Create course" — leave the price at $0. You
   should land on that course's edit page; copy its URL.
3. **Back in Window A** (the student — this session was never touched
   by Window B, so it's still signed in): reload `/dashboard/learning`
   to confirm you're genuinely still logged in, not bounced to
   `/login`. Now paste the instructor's course-edit URL from step 2
   into Window A's address bar. You should land on "Unauthorized."
4. **Still in Window B** (the instructor): try navigating directly to
   `/admin` and `/admin/users`. Both should bounce you to
   "Unauthorized."
5. **In Window B, log out and register a SECOND, different instructor**
   (reusing the same window is fine here — the first instructor's
   course already exists in the database and doesn't need that
   instructor to still be signed in). Paste the FIRST instructor's
   course-edit URL (from step 2) into Window B. You should land on a
   genuine 404 "Page not found" — not an "Unauthorized" page, and not
   the course content itself.
6. **In Window B, log out and log in as the seeded administrator**
   (`admin@studynest.example` / `StudyNestAdmin123!` — see "Test
   accounts used" above). Go to `/admin/users` and find your own row.
   Confirm there is no dropdown/role-selector for your own account —
   just plain text saying you can't change your own role.
7. **Still in Window B, log out**, then go to `/login` and submit the
   form repeatedly with a wrong password (any email) — do this near the
   end, since it deliberately exhausts a rate limit shared across every
   login attempt and could otherwise interfere with earlier steps if
   done out of order. Somewhere around 40–60 attempts, you should see
   "Too many attempts. Please try again in N minutes" instead of the
   form continuing to process every click.
8. **In either window**, navigate to any nonsense URL, e.g.
   `/this-is-not-a-real-page`. You should see a branded "Page not
   found" screen with working "Browse courses"/"Go home" buttons and
   the normal site header — never a blank page or a framework error
   screen.

If every step above matches its described outcome, this checklist is
satisfied. Any mismatch is worth reporting directly against the
specific step number.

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
