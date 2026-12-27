# StudyNest reviewer guide

A focused walkthrough for verifying StudyNest - currently through
**Day 5** (course discovery: search, filters, sorting, pagination) -
without needing to read the source first. For full technical reference
see `docs/API.md`, `docs/DATABASE.md`, `docs/AUTH.md`, and
`docs/ARCHITECTURE.md`. Screenshots referenced below live in
`docs/screenshots/`.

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
not assumed from an earlier day's notes.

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
- `docs/API.md` §10/§15-18, `docs/DATABASE.md` ("Day 4"/"Day 5"
  sections), `docs/AUTH.md` §22 - full technical reference.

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
- Image uploads and expanded administration are Day 6 scope and are
  not implemented here.
- Title sorting uses SQLite's default BINARY collation (ASCII
  uppercase sorts before lowercase) - every seeded title is
  conventionally capitalised, so this is not visible in practice, but
  it is not a locale-aware collation.
- Search does not claim full Unicode case-folding - only SQLite's
  default ASCII case-insensitive `LIKE` behaviour, verified and
  documented, not assumed.
- The legacy `Enrollment.progress` backfill for the seeded fictional
  dataset is a deterministic, explicitly-synthetic approximation, not
  recovered historical activity - see `docs/DATABASE.md`.
