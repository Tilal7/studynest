# StudyNest reviewer guide

A focused walkthrough for verifying StudyNest - currently through
**Day 7** (testing, error handling and security hardening) - without
needing to read the source first. For full technical reference see
`docs/API.md`, `docs/DATABASE.md`, `docs/AUTH.md`, `docs/UPLOADS.md`,
`docs/ADMIN.md`, `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, and
`docs/MANUAL_TESTS.md`. Screenshots referenced below live in
`docs/screenshots/`.

## What Day 7 adds

- **A genuinely isolated automated-test environment.** `npm run
test:e2e` provisions its own temporary database, uploads directory,
  secret, and port before anything runs - it never touches a
  developer's real `prisma/dev.db` or `uploads/` directory.
- **Registration and login rate limiting**, layered on top of the
  existing per-account lockout - try submitting the login form with a
  wrong password repeatedly and a friendly "Too many attempts" message
  appears instead of the form continuing to process every attempt
  (`docs/screenshots/day7-rate-limit-message.png`).
- **A branded 404** for any unknown route, not just a bare framework
  default - try `http://localhost:3000/this-does-not-exist`
  (`docs/screenshots/day7-404-desktop.png`,
  `docs/screenshots/day7-404-mobile.png`).
- **Global error recovery.** If a page ever fails to render, a
  friendly "Something went wrong" screen with a working "Try again"
  button appears instead of a blank page or a framework stack trace -
  verified manually (see `docs/SECURITY.md` §16 for why this one case
  is not automated).
- **Security headers and a Content Security Policy** on every
  response - open any page's DevTools Network panel and inspect the
  response headers to see them directly.
- **A full, evidence-based security review** -
  [`docs/SECURITY.md`](SECURITY.md) - and a reproducible three-role
  manual test checklist - [`docs/MANUAL_TESTS.md`](MANUAL_TESTS.md).

## What Day 6 adds

- **Optional course cover images.** JPEG/PNG/WebP only, 2,097,152
  bytes (2 MiB) max, verified by binary signature and then by actually
  decoding the file - not by trusting the extension or declared MIME
  type. Every accepted image is re-encoded to WebP, auto-oriented,
  proportionally resized (never upscaled) to at most 1200px wide, and
  stripped of EXIF/metadata before it's ever stored. See
  `docs/UPLOADS.md` for the exact validation pipeline.
- **A branded, category-aware placeholder** for any course without a
  cover - never a generic grey box - so the catalogue, course page,
  dashboards and admin table all look finished regardless of whether
  an instructor has uploaded an image yet.
- **An admin panel** (`/admin`, `/admin/users`, `/admin/courses`) with
  real database-backed counts, a users table with functional role
  changes (self-demotion and last-administrator removal are both
  blocked), and a courses table with publish/unpublish/delete actions
  that reuse the exact same service logic the instructor dashboard
  already uses - not a second, parallel implementation.
- **Session revocation on a genuine role change** - a demoted user's
  existing sessions are revoked in the same database transaction as
  the role change, so they can't keep using their old permissions in
  an already-open tab.
- **Four of the 21 seeded courses ship with an original, fictional
  cover image** (hand-authored abstract compositions, never
  downloaded or copyrighted) so a reviewer sees both states - with
  cover and placeholder - without uploading anything first.

**One verified filtered browser URL relevant to Day 6** (open this
directly): `http://localhost:3000/courses/python-for-data-analysis` -
shows "Python for Data Analysis" with its seeded cover image in the
16:9 frame at the top of the page.

## What Day 5 adds

- **Search** across course title and description, case-insensitive,
  combined with category/level filters and four sort options.
- **Server-side pagination** (9 courses per page) with accurate counts
  and Previous/Next/numbered-page navigation.
- **A fourth category, Business**, alongside Development/Design/Data
  Science - 21 published seed courses across all four categories and
  all three difficulty levels, including several free courses.
- **The entire discovery state lives in the URL** - search term,
  category, level, sort and page are all shareable, survive a refresh,
  and respond correctly to browser Back/Forward.

**One verified filtered browser URL** (open this directly):
`http://localhost:3000/?search=python&category=DATA_SCIENCE&level=BEGINNER&sort=price-asc`
— shows exactly "Python for Data Analysis".

**One verified filtered API URL**:
`http://localhost:3000/api/courses?search=python&category=DATA_SCIENCE&level=BEGINNER&sort=price-asc&page=1`
— returns the same single course as JSON, with a `pagination` object.

## Day 5 walkthrough

1. Open `http://localhost:3000/`. The catalogue shows **21 courses
   found** (on a fresh seed) across a 3-column grid, newest first.
2. Type `python` into **Search courses**. After a brief pause (it
   debounces - it does not search on every keystroke), three courses
   appear, all genuinely matching "python" in their title.
3. Clear the search and type `Figma` instead. One course appears -
   "Design Systems Fundamentals" - even though "Figma" is not in its
   title, only its description.
4. Clear the search. Click **Next page** at the bottom of the full
   21-course catalogue - the URL gains `&page=2`, and a different set of
   courses appears (21 courses at 9 per page is 3 pages, so a second
   page always exists here).
5. Set **Category** to "Business" and **Level** to "Beginner". Only 2
   courses match - too few for a second page, so the pagination controls
   correctly disappear rather than showing a dead "Next page".
6. Change **Sort by** to "Price: Low to High" - the free course
   ("Customer-Centric Branding") appears first.
7. Copy the current URL (`category=BUSINESS&level=BEGINNER&sort=price-asc`),
   open it in a new private/incognito window - the exact same 2-course
   filtered, sorted view appears.
8. Press the browser's **Back** button - the previous state (before this
   filter was applied) returns, not a blank or default page.
9. Search for something that doesn't exist, e.g. `zzzznotarealcourse`.
   An empty state appears with a **Clear filters** action - click it to
   confirm it returns to the full catalogue.
10. Resize to ~375px (or use DevTools' device toolbar) - search,
    category, level and sort controls remain visible and usable, with
    no horizontal scrolling.
11. Open any course and confirm enrolment, the lesson player, and
    progress tracking (Day 4) still work exactly as before - Day 5
    changed discovery only.

Every step above was verified against the actual seeded data while
writing this guide (see `docs/QA_REPORT.md` §37.6), not assumed from the
feature's design - an earlier draft of this walkthrough paired the
pagination demo with the Business/Beginner filter, which only ever has
2 results and so never shows a second page; that step now runs against
the unfiltered catalogue instead, where a second page is guaranteed to
exist.

## Day 6 walkthrough

**6a. Instructor cover upload**

A cover can be added at **either** point: on `/dashboard/courses/new`
itself (choose a file, see the preview, then **Create draft course** -
the cover is already attached on the very next page, no separate
upload step needed), or afterward from the course editor, below. The
editor is also the only place to replace or remove an existing cover,
so the rest of this walkthrough continues there.

1. Sign in as the instructor (`hannah.whitfield@example.com`) and open
   `/dashboard/courses/building-responsive-interfaces/edit` - a course
   that has no seeded cover.
2. In the new **Cover image** section, try uploading a non-image file
   (for example a `.txt` file) - a clear inline error appears
   immediately, no course data is lost, and nothing is saved.
3. Choose a real JPEG/PNG/WebP file under 2 MiB - a preview appears
   immediately, before anything is sent to the server. Click **Save
   cover** - a success message appears and the preview becomes the
   saved cover.
4. Reload the page - the cover persists (it's stored server-side, not
   just in local component state).
5. Click **Remove cover** - a confirmation is required, then the
   section returns to its empty, no-cover state and the course falls
   back to its category placeholder everywhere it's shown.

**6b. Student browsing with covers and placeholders**

1. Sign in as a student (`olivia.bennett@example.com`) and open the
   homepage. Courses with a seeded cover (e.g. "Modern JavaScript
   Foundations", "Python for Data Analysis") show their real image;
   courses without one show the category-tinted placeholder icon -
   never a broken image or a blank card.
2. Open `/courses/python-for-data-analysis` - the same cover appears
   in a consistent 16:9 frame at the top of the page.
3. Open `/dashboard/learning` - any enrolled course with a cover shows
   it on its dashboard card too, the same image, not a re-fetched or
   differently-cropped one.
4. Try opening an instructor's **draft** course's cover image URL
   directly (copy the image `src` from a published course and swap in
   a draft course's slug/key) - it does not resolve for a student; a
   draft's cover is only visible to its owning instructor or an admin.

**6c. Admin overview, users, and course management**

1. Sign in as the administrator (`admin@studynest.example`) and open
   `/admin`. The overview shows real counts - total users (split by
   student/instructor/admin), total courses (split by
   published/draft), and total enrolments - no fabricated revenue or
   growth metrics.
2. Open `/admin/users`. Every user's name, email, role, and joined
   date are listed; the administrator's own row is clearly marked and
   has no role-change control (self-demotion is blocked at the UI and
   the server).
3. Change a student account's role to Instructor using the row
   control - a confirmation is required, then a clear success message
   appears and the table reflects the new role without a full page
   reload being necessary to trust it.
4. Open `/admin/courses`. Each row shows a cover thumbnail (or
   placeholder), title, owning instructor, category, status, lesson
   count, enrolment count, and a last-updated timestamp.
5. Unpublish a currently-published course that belongs to Hannah
   (not the admin) - the admin can do this despite not owning the
   course, because the action is admin-authorised, not
   ownership-authorised. Publish it again to restore the original
   state before continuing.
6. Click **Delete** on a course with lessons and enrolments - the
   confirmation explicitly names the course and states that its
   lessons, enrolments, and learning progress will be removed, not a
   generic "are you sure?". Cancel it - nothing happens.

## What Day 4 adds

- Students enrol in published courses (free or paid - no real payment
  is ever collected anywhere in this project).
- A real student dashboard (`/dashboard/learning`): enrolled-course
  count, lessons-completed count, average progress, a "Continue
  Learning" area, and an empty state for a brand-new student.
- A lesson player (`/learn/[slug]/[lessonId]`) with previous/next
  navigation in the course's real lesson order, a curriculum sidebar
  with completion ticks, a styled (non-functional) video placeholder,
  and a mark-complete/incomplete control.
- Server-derived progress, consistent across the dashboard,
  course-detail page, and player, after every action and after
  refresh/logout/login.
- Content protection: a non-enrolled student cannot open lesson
  content by guessing its URL; an owning instructor/admin can preview
  a lesson without creating a completion record.

## 1. Install and start

Don't assume `node_modules`, `.env`, or a seeded database already
exist - run every step below from a clean clone/extraction.

**Bash (macOS/Linux/Git Bash):**

```bash
npm install
cp .env.example .env
npm run generate-secret     # overwrites the public placeholder AUTH_SECRET
npm run db:migrate:deploy
npm run db:seed
npm run dev
```

**PowerShell (Windows):**

```powershell
npm install
Copy-Item .env.example .env
npm run generate-secret
npm run db:migrate:deploy
npm run db:seed
npm run dev
```

Open `http://localhost:3000`. `npm install` also runs `prisma
generate` automatically.

## 2. Accounts to use

These are fictional, local-evaluation-only credentials - see
`docs/AUTH.md` §17 for the full list and why they're safe to document.

| Role                                                                                                | Email                          | Password             |
| --------------------------------------------------------------------------------------------------- | ------------------------------ | -------------------- |
| Student A - already enrolled in several courses                                                     | `olivia.bennett@example.com`   | `StudyNest123!`      |
| Student B - enrolled in a _different_ set of courses (used below for the non-enrolled-access check) | `daniel.okafor@example.com`    | `StudyNest123!`      |
| Instructor - owns "Modern JavaScript Foundations"                                                   | `hannah.whitfield@example.com` | `StudyNest123!`      |
| Administrator                                                                                       | `admin@studynest.example`      | `StudyNestAdmin123!` |

Verified directly against `prisma/seed.ts` before writing this guide,
not assumed from an earlier day's notes - including for this Day 6
revision, where the admin account (seeded as "Ava Sinclair") and all
four student/instructor accounts above were re-confirmed against the
current seed script rather than carried forward unchecked.

## 3. Core walkthrough

You can either register a brand-new student account to see the
empty-dashboard state first, or sign in directly as one of the
accounts above. Both paths are covered below.

**3a. New-student empty state**

1. Register a new account at `/register` with role "Student".
2. You land on `/dashboard/learning` showing "You haven't enrolled in
   any courses yet" and a "Browse courses" action - not an empty grid,
   not a crash.

**3b. Enrol, complete lessons, verify progress persistence**

1. From the homepage, open any course (e.g. "Modern JavaScript
   Foundations" - a paid, $49 course).
2. Click **Enrol — $49.00** (or **Enrol for free** on a free course).
   No payment form of any kind appears - enrolment is instant. The
   button area now shows **Continue Learning** with a 0% progress bar.
3. Click **Continue Learning** - it opens the first lesson
   (`/learn/modern-javascript-foundations/...`), not just a generic
   course page.
4. Click **Mark as complete**. The progress bar and percentage update
   immediately, and the button becomes **Mark as incomplete**.
5. **Reload the page.** Progress is still there - it's read from the
   database, not a browser-only counter.
6. Go back to the course page (`/courses/modern-javascript-foundations`)
   and to `/dashboard/learning`. The same percentage appears in all
   three places.
7. Use **Next →** / **← Previous** to move between lessons - the order
   matches the course's real lesson order, not lesson ids.
8. Click **Mark as incomplete** on a completed lesson - the percentage
   decreases. Click it again - no error (idempotent).
9. Mark every lesson in the course complete. The player shows "You've
   completed this course!" and the dashboard shows a **Completed**
   badge with a **Review course** action instead of "Continue
   Learning".

**3c. Content protection - a non-enrolled student cannot guess a lesson
URL**

1. Sign in as Student A (`olivia.bennett@example.com`), open a course
   she's enrolled in (e.g. "Python for Data Analysis"), open any
   lesson, and copy its full URL from the address bar.
2. Sign out, sign in as Student B (`daniel.okafor@example.com`) - who
   is **not** enrolled in that course - and paste the exact same URL.
3. You're redirected back to the course's public page, not the lesson
   - the lesson's content never renders for Student B.

**3d. Instructor preview - no completion record is ever created**

1. Sign in as the instructor (`hannah.whitfield@example.com`), open
   "Modern JavaScript Foundations" (a course she owns), and open any
   lesson from the curriculum list.
2. You see the full lesson content and a **Preview mode** banner -
   but there is no mark-complete control at all. There is nothing to
   click that would record a completion for the instructor's account.

**3e. Mobile check**

Resize the browser to roughly 375px wide (or use DevTools' device
toolbar) and repeat steps 3b-3d. The dashboard, course page, and
player should all remain usable with no horizontal scrolling.

## 4. Where the tests and docs live

- `tests/integration/lesson-completion-integrity.test.ts` - proves the
  database-level cross-course integrity guarantee directly through
  Prisma Client, bypassing every service.
- `tests/integration/enrollment-service.test.ts`,
  `completion-service.test.ts`, `lesson-entitlement.test.ts` - service
  behaviour: idempotency, concurrency, the entitlement composition
  rule, unpublish/republish behaviour.
- `tests/integration/seed-fixture-init.test.ts` - the required
  regression proving a fictional enrolment's synthetic progress
  backfill never reapplies after a student clears it and the seed
  script reruns.
- `tests/e2e/learning.spec.ts` - the browser-driven version of the
  walkthrough above (Desktop Chrome + Mobile Safari).
- `tests/integration/course-discovery.test.ts`,
  `course-discovery-pagination.test.ts` - search (including literal
  `%`/`_`/apostrophe/SQL-injection-shaped handling), combined filters,
  all four sort orders with deterministic tie-breaks, and multi-page
  pagination, against real database fixtures.
- `tests/integration/category-expansion.test.ts` - the BUSINESS
  category migration, verified against the actual applied migration.
- `tests/e2e/catalogue.spec.ts` - the Day 5 discovery walkthrough above,
  browser-driven (Desktop Chrome + Mobile Safari), including debounce,
  URL state, and Back/Forward.
- `tests/integration/image-processing.test.ts` - the signature/decode
  validation pipeline: valid JPEG/PNG/WebP, empty/oversized/malformed
  /corrupted files, signature-MIME mismatches, renamed HTML/script
  files, rejected SVG, rejected animated WebP, excessive decoded
  dimensions, and confirmation that re-encoding strips metadata.
- `tests/integration/cover-storage.test.ts` - safe filename generation,
  path-traversal/absolute-path rejection, exclusive (non-overwriting)
  file creation, and best-effort delete behaviour.
- `tests/integration/course-cover-service.test.ts` - the full
  upload/replace/remove lifecycle against a real database and an
  isolated temporary storage directory, including that a failed
  replacement preserves the previous valid cover.
- `tests/integration/admin-role-service.test.ts` - admin-only role
  changes, self-demotion and last-administrator protection (including
  a genuine concurrent-reciprocal-demotion test), and session
  revocation on a real role change.
- `tests/e2e/admin-and-covers.spec.ts` - the Day 6 walkthrough above,
  browser-driven (Desktop Chrome + Mobile Safari): instructor upload/
  replace/invalid-file/remove, student browsing and draft-image
  protection, and admin overview/role-change/publish/unpublish/delete.
- `docs/API.md` §10/§15-19, `docs/DATABASE.md` ("Day 4"-"Day 6"
  sections), `docs/AUTH.md` §22-23, `docs/UPLOADS.md`, `docs/ADMIN.md`
  - full technical reference.

Run everything:

```bash
npm run lint && npm run format:check && npm run typecheck
npm run test
npm run build
npm run test:e2e
npm run audit-submission   # security/forbidden-file scan - see docs/QA_REPORT.md
```

## 5. Known limitations (stated plainly, not hidden)

- No real payment collection exists for any course, regardless of its
  listed price - this is explicit, by design, not a gap.
- Title sorting uses SQLite's default BINARY collation for anything
  the new `NOCASE` collation doesn't cover, and search does not claim
  full Unicode case-folding - only SQLite's default ASCII
  case-insensitive behaviour, verified and documented, not assumed.
- The legacy `Enrollment.progress` backfill for the seeded fictional
  dataset is a deterministic, explicitly-synthetic approximation, not
  recovered historical activity - see `docs/DATABASE.md`.
- Cover images are stored on local disk outside the webroot, not in a
  persistent object store - on a deployment platform with an
  ephemeral or read-only filesystem, uploaded covers would not survive
  a redeploy. See `docs/UPLOADS.md` "Storage location and
  limitations."
- There is no scheduled job to delete orphaned cover files (a file
  written just before a crash with no matching database reference) -
  the upload sequence is designed so this is rare and always
  harmless-but-unused disk space, never a dangling reference, and
  `docs/UPLOADS.md` documents the manual cleanup procedure.
- General user-account deletion is not implemented - the brief asks
  for protection against self-deletion mistakes, not a deletion
  feature, so none was added. See `docs/ADMIN.md` "Account-deletion
  scope."
- Explicit publication-status attribution (who changed a course's
  status, and when) is recorded going forward from Day 6 only - it is
  never fabricated for courses published before this feature existed.
