# StudyNest API (Day 3)

Course and lesson management as a REST API, built on top of the Day 2
authentication system. Every endpoint below is implemented as a Next.js
Route Handler and documents actual, shipped behaviour - not a proposed
contract that differs from the code.

## 1. Overview

- **Base URL (local evaluation)**: `http://localhost:3000`
- **Format**: JSON in, JSON out. No other content type is accepted for
  mutations.
- **Versioning**: none yet - this is the only version.

## 2. Authentication

StudyNest's session system (`docs/AUTH.md`) is cookie-based, not
token-based: there is no `POST /api/login` endpoint, because login is
implemented as a Next.js Server Action (`src/app/login/actions.ts`),
not a REST route, and this project deliberately does not invent a
parallel REST login endpoint just to make curl scripting easier (doing
so would mean two different authentication code paths to keep secure).

Every API request that needs to act as a specific user relies on the
**existing browser session cookie** (`studynest_session`, `HttpOnly`,
`SameSite=Lax`) sent automatically by the browser. See §11 for exactly
how a reviewer establishes one and reuses it from a script.

- **Missing or invalid session on a protected request** → `401 UNAUTHENTICATED`.
- **Valid session, wrong role or not the resource owner** → `403 FORBIDDEN`
  (if the resource's existence is already public) or `404` (if revealing
  "not yours" would itself leak a draft's existence - see §6).

## 3. Request requirements

- **Content-Type**: every mutating request (`POST`/`PATCH`/`DELETE` with
  a body) must send `Content-Type: application/json`. Anything else is
  rejected with `400 INVALID_REQUEST` before the body is even parsed.
- **Body size**: a generous 100,000-byte ceiling on request bodies,
  checked from `Content-Length` before parsing - comfortably above any
  legitimate course/lesson payload (the longest single field, lesson
  content, is capped at 20,000 characters by the field's own Zod
  validation; the body limit is a cheap first-line guard against
  something much larger being thrown at the parser at all, not the
  actual trust boundary).
- **Malformed JSON**: rejected with `400 INVALID_REQUEST`, never a raw
  parser error or a `500`.

## 4. Mutation origin / CSRF policy

Server Actions get Next.js's built-in `Origin`-header verification
automatically (docs/AUTH.md §14); plain Route Handlers do **not**, so
this project reproduces the same policy by hand for every
state-changing Route Handler (`POST`/`PATCH`/`DELETE`):

- The request's `Origin` header must be present and must exactly match
  the server's own configured origin (`APP_URL`).
- **Fails closed**: a missing, malformed, or mismatched `Origin` header
  is rejected with `403 FORBIDDEN` - a request with no `Origin` header
  at all is never treated as trustworthy "probably same-origin" traffic.
- `X-Forwarded-*` headers are never consulted for this check (they are
  attacker-controllable unless a trusted proxy strips and re-sets them,
  which this project doesn't configure).
- `GET` requests never mutate state, so they carry no `Origin`
  requirement.

**Practical effect for reviewers**: every `curl`/`Invoke-RestMethod`
example in this document includes an explicit `Origin` header for
mutations. Omit it and you'll get a `403`, by design.

## 5. Response contract

Every endpoint returns one of exactly two shapes.

**Success:**

```json
{
  "success": true,
  "data": { "...": "..." }
}
```

**Error:**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Please correct the highlighted fields.",
    "fieldErrors": { "title": ["Title must be at least 5 characters."] }
  }
}
```

`fieldErrors` is present only for validation failures; every other
error omits it.

### Error codes

| Code               | HTTP status | Meaning                                                                                                                                                     |
| ------------------ | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VALIDATION_ERROR` | 400         | Input failed Zod validation - see `fieldErrors`.                                                                                                            |
| `INVALID_REQUEST`  | 400         | Malformed JSON, wrong Content-Type, body too large, or a structurally invalid request (e.g. a reorder list that doesn't match the course's actual lessons). |
| `UNAUTHENTICATED`  | 401         | No valid session cookie.                                                                                                                                    |
| `FORBIDDEN`        | 403         | Authenticated, but the wrong role, not the resource's owner, or a rejected cross-origin/missing-Origin mutation.                                            |
| `COURSE_NOT_FOUND` | 404         | The course doesn't exist, **or** it's a draft this actor isn't allowed to see (these are deliberately indistinguishable - see §6).                          |
| `LESSON_NOT_FOUND` | 404         | The lesson doesn't exist in the specified course (including a real lesson id that belongs to a _different_ course).                                         |
| `CONFLICT`         | 409         | The resource changed or was removed between an authorization check and the write that depended on it.                                                       |
| `INTERNAL_ERROR`   | 500         | An unexpected server failure. Never contains a stack trace, SQL, or any internal detail - logged server-side, generic message to the client.                |

### HTTP status codes used

`200` (read/update/delete/reorder/publish success), `201` (created),
`400`, `401`, `403`, `404`, `409`, `500`. Deletion returns `200` with a
small confirmation body (`{ "slug": "..." }` or `{ "lessonId": "..." }`),
not `204` - chosen for symmetry with every other endpoint's
`{success,data}` envelope, and consistently tested as such (never a
bare `200` masking a failed operation - a failure is always a
`success:false` body with a 4xx/5xx status).

## 6. Role and ownership policy

| Actor              | Can do                                                                                                                                                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Guest (no session) | Read published course summaries/details and lesson outlines. Any write → `401`.                                                                                                                                                                                                                  |
| Student            | Same reads as a guest. Any write → `403`. (Enrolment-gated full lesson content is Day 4 - see §15.)                                                                                                                                                                                              |
| Instructor         | Create courses under their own identity. Read/manage their **own** courses (draft or published) and their lessons. Read published courses/outlines from everyone else, same as a guest. Writing to another instructor's course → `404` if it's their draft, `403` if it's published (see below). |
| Administrator      | Read and manage **every** course and lesson, draft or published. Cannot create a course under their own session (see §8) - only instructors author new courses.                                                                                                                                  |

**Why a non-owner's denial is sometimes 404 and sometimes 403** (the
one subtle rule in this table, confirmed with an advisor review before
implementation): if a non-owning instructor could get a `403` ("this
exists, but it's not yours") for someone else's **draft**, they could
fingerprint which draft slugs exist on the platform just by noticing
`403` vs `404` - exactly the kind of account/resource enumeration the
Day 2 login design was built to avoid for usernames. So:

- Non-owner, resource is a **draft** → `404 COURSE_NOT_FOUND` (looks
  identical to "doesn't exist").
- Non-owner, resource is **published** → `403 FORBIDDEN` (its existence
  is already public knowledge via the catalogue, so there's nothing
  left to conceal - this is a plain ownership denial).
- A **student or guest** gets `403`/`401` immediately, before the
  resource is even looked up - no existence question ever arises for
  them.

This is enforced centrally in `src/server/auth/course-authorization.ts`
(`assertCanManageCourse`, `assertCanView`), not duplicated per route.

## 7. Publication visibility policy

`Course.status` is `DRAFT` or `PUBLISHED` (`Course.publishedAt` records
the most recent publish time; `null` while a draft). This is enforced
as a security rule in the service layer, not a UI-level filter - every
read path below ultimately calls the same `getCourseForActor` /
`getLessonsForActor` functions:

- Homepage catalogue, `GET /api/courses`, category/level filtering:
  published courses only, always.
- `GET /api/courses/[slug]` and the public `/courses/[slug]` page: a
  draft resolves to `404` for everyone except its owner and admins.
- `GET /api/courses/[slug]/lessons`: for a guest, a student, or a
  non-owning instructor, returns **outline only** - `id`, `title`,
  `position`. No `content`, no `videoUrl`, regardless of whether the
  course is published. The owning instructor and admins get full rows.
  This is enforced by the DTO the service returns, not by hiding fields
  in a React component - the data is never sent to the client at all.
- Unpublishing a course removes it from every one of the above
  immediately (no cache to invalidate - every read is a fresh database
  query; see `dynamic = "force-dynamic"` on the relevant pages).

## 8. Price representation

`priceCents` is the **only** accepted representation - a non-negative
integer number of US-cent minor units. No decimal/float price field
exists anywhere in the API. Validated as: integer (fractional cents
rejected), finite (rejects `NaN`/`Infinity`), `>= 0`, and `<= 1,000,000`
($10,000.00 - a deliberately generous but finite ceiling, so a typo
can't silently create a six-figure course). The instructor-facing UI
accepts a dollar-and-cents string (e.g. `"49.99"`) and converts it to
`priceCents` before it ever reaches validation - the API itself never
accepts a decimal string.

## 9. Slug policy

Every course has a unique, URL-stable slug, generated once from its
title at creation time (`src/lib/courses/slug.ts`) and **never
regenerated when the title is later edited** - editing a title does not
change the slug, so bookmarks, shared links, and (eventually) enrolment
links never silently break.

Generation: lower-cased, diacritics stripped (`"Café"` → `"cafe"`),
anything outside `[a-z0-9]` collapsed to a single `-`, leading/trailing
separators trimmed. A title with no representable Latin characters
(e.g. entirely non-Latin script) falls back to `course-<random>`.
Collisions - including two instructors creating same-titled courses
concurrently - are resolved by retrying against the database's own
unique constraint on `slug` with a numeric suffix (`-2`, `-3`, ...) up
to 25 attempts; the constraint itself is the final authority, not an
application-level pre-check, so the retry loop also correctly handles
a genuine race between two concurrent creations. A raw Prisma
uniqueness error is never exposed to the client - if all 25 attempts
somehow collide, the client gets `409 CONFLICT` with a plain-language
message.

## 10. Day 4 readiness

Enrolment-gated full lesson content for students, course-creation
flows, and progress mutations are explicitly **not** implemented here -
see `docs/AUTH.md` §21 and `docs/ARCHITECTURE.md` for how
`requireRole`/ownership-scoping already extends cleanly to that work.

---

## 11. Establishing a test session (for reviewers)

There is no REST login endpoint (§2). To call a protected endpoint from
outside the browser, capture a real session cookie from an actual
login and reuse it.

**Bash / curl, using a cookie jar:**

```bash
# 1. Log in through the real login page with a headless-capable tool,
#    or simplest of all: log in in your normal browser, then open
#    DevTools -> Application -> Cookies -> copy the `studynest_session`
#    value for http://localhost:3000.
# 2. Reuse it directly:
curl http://localhost:3000/api/instructor/courses \
  -H "Cookie: studynest_session=<paste the value here>"

# Mutations also need the Origin header (see §4):
curl -X POST http://localhost:3000/api/courses \
  -H "Cookie: studynest_session=<paste the value here>" \
  -H "Content-Type: application/json" \
  -H "Origin: http://localhost:3000" \
  -d '{"title":"My New Course","description":"A sufficiently long description for validation.","category":"DEVELOPMENT","level":"BEGINNER","priceCents":4900}'
```

**PowerShell**, using `Invoke-WebRequest`'s session object (logs in
with a real HTTP POST to the Server Action's endpoint, which works
because Server Actions are still just a POST under the hood - this
captures the resulting cookie automatically):

```powershell
# Log in via the browser once, then copy the cookie value the same way
# as above, and reuse it per-request:
$cookie = "studynest_session=<paste the value here>"
Invoke-RestMethod -Uri "http://localhost:3000/api/instructor/courses" `
  -Headers @{ Cookie = $cookie }

Invoke-RestMethod -Uri "http://localhost:3000/api/courses" -Method Post `
  -Headers @{ Cookie = $cookie; Origin = "http://localhost:3000" } `
  -ContentType "application/json" `
  -Body '{"title":"My New Course","description":"A sufficiently long description for validation.","category":"DEVELOPMENT","level":"BEGINNER","priceCents":4900}'
```

The automated test suite does the equivalent thing programmatically:
`tests/e2e/course-api.spec.ts` logs in through the real UI with
Playwright, then issues raw HTTP requests (`page.request.*`) that
automatically carry that same browser-managed session cookie - the
cleanest way to exercise the real authenticated API surface without a
hand-rolled login endpoint existing just for tests.

Fictional reviewer accounts (never real credentials - see
`docs/AUTH.md` §17): `hannah.whitfield@example.com` and
`marcus.ferreira@example.com` (both `StudyNest123!`).

---

## 12. Endpoints

### `GET /api/courses`

Public catalogue - published courses only.

- **Access**: public.
- **Query parameters**: `category` (`DEVELOPMENT`\|`DESIGN`\|`DATA_SCIENCE`, optional), `level` (`BEGINNER`\|`INTERMEDIATE`\|`ADVANCED`, optional).

```bash
curl "http://localhost:3000/api/courses?category=DESIGN&level=BEGINNER"
```

```json
{
  "success": true,
  "data": {
    "courses": [
      {
        "id": "...",
        "title": "...",
        "slug": "...",
        "description": "...",
        "category": "DESIGN",
        "level": "BEGINNER",
        "priceCents": 3900,
        "instructorName": "...",
        "lessonCount": 5,
        "createdAt": "..."
      }
    ]
  }
}
```

Invalid filter value → `400 INVALID_REQUEST`.

### `POST /api/courses`

Creates a new `DRAFT` course owned by the authenticated instructor.

- **Access**: `INSTRUCTOR` only (not even an admin - see §6).
- **Body**: `title` (string, 5-100 chars, trimmed), `description` (string, 20-2000 chars), `category`, `level`, `priceCents` (integer cents, 0-1,000,000). No other field is accepted - `instructorId`, `status`, `id`, `publishedAt`, etc. all fail validation (`.strict()` schema) rather than being silently dropped.

```bash
curl -X POST http://localhost:3000/api/courses \
  -H "Cookie: studynest_session=..." -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"title":"Modern CSS Layout","description":"A practical course on Flexbox and Grid for real layouts.","category":"DEVELOPMENT","level":"INTERMEDIATE","priceCents":4900}'
```

```json
{
  "success": true,
  "data": {
    "id": "...",
    "title": "Modern CSS Layout",
    "slug": "modern-css-layout",
    "status": "DRAFT",
    "publishedAt": null,
    "...": "..."
  }
}
```

`401` (no session), `403` (student, or an admin trying to create),
`400` (validation).

### `GET /api/courses/[slug]`

Course detail, shaped by the actor's permissions (§6, §7).

```bash
curl http://localhost:3000/api/courses/modern-css-layout
```

`200` with the full `CourseDetailDTO` if visible; `404 COURSE_NOT_FOUND`
if it doesn't exist or is a draft this actor can't see.

### `PATCH /api/courses/[slug]`

Updates permitted fields on an authorised course. Omitted fields are
left unchanged; the slug, status, and ownership are never touched here.

- **Access**: the owning instructor, or any admin.
- **Body**: any non-empty subset of `title`, `description`, `category`, `level`, `priceCents`. An empty body → `400`.

```bash
curl -X PATCH http://localhost:3000/api/courses/modern-css-layout \
  -H "Cookie: studynest_session=..." -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"priceCents":5900}'
```

`404` (non-owner, draft) / `403` (non-owner, published) / `401` (no
session) / `400` (empty body or invalid field).

### `DELETE /api/courses/[slug]`

Deletes an authorised course. **Cascades to its lessons and student
enrolment records** at the database level (the existing Day 1
relational rule, unchanged) - the instructor UI's confirmation dialog
states this explicitly before the request is ever sent.

```bash
curl -X DELETE http://localhost:3000/api/courses/modern-css-layout \
  -H "Cookie: studynest_session=..." -H "Origin: http://localhost:3000"
```

`200` with `{ "slug": "modern-css-layout" }`. Same ownership rules as
`PATCH`.

### `PATCH /api/courses/[slug]/publication`

Publishes or unpublishes an authorised course.

- **Body**: `{ "action": "PUBLISH" }` or `{ "action": "UNPUBLISH" }`.

```bash
curl -X PATCH http://localhost:3000/api/courses/modern-css-layout/publication \
  -H "Cookie: studynest_session=..." -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"action":"PUBLISH"}'
```

Publishing sets `publishedAt` to now; unpublishing clears it to `null`.
Both are idempotent in effect - publishing an already-published course
simply refreshes `publishedAt`; unpublishing an already-draft course is
a no-op on `status`. No minimum-lesson-count or other invented
prerequisite is enforced (deliberately - see `docs/QA_REPORT.md` for
why this scope was kept to exactly what the assignment asked for).

### `GET /api/courses/[slug]/lessons`

Lesson list, shaped by the actor's permissions (§7).

```bash
curl http://localhost:3000/api/courses/modern-css-layout/lessons
```

```json
{
  "success": true,
  "data": { "lessons": [{ "id": "...", "title": "Flexbox Basics", "position": 1 }] }
}
```

(Outline-only shape shown; the owner/admin response additionally
includes `content`, `videoUrl`, `courseId`, timestamps.)

### `POST /api/courses/[slug]/lessons`

Creates a lesson in an authorised course, appended at the end - the
server derives `position`, never the client.

- **Body**: `title` (3-150 chars), `content` (10-20,000 chars), `videoUrl` (optional; `http`/`https` only - `javascript:`, `file:`, and every other scheme are rejected, since this value is only ever rendered as a link/`src` on the client and the server never fetches it).

```bash
curl -X POST http://localhost:3000/api/courses/modern-css-layout/lessons \
  -H "Cookie: studynest_session=..." -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"title":"Flexbox Basics","content":"An introduction to the flex container and item model."}'
```

`201` with the created lesson.

### `PATCH /api/courses/[slug]/lessons/[lessonId]`

Updates an authorised lesson. `position` is never accepted here -
reordering is the dedicated endpoint below. Scoped by **both** the
lesson id **and** the resolved course's id together, so a request
combining an instructor's own course slug with a lesson id that
actually belongs to a different course resolves to `404
LESSON_NOT_FOUND`, not a successful edit of someone else's lesson.

```bash
curl -X PATCH http://localhost:3000/api/courses/modern-css-layout/lessons/<lessonId> \
  -H "Cookie: studynest_session=..." -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"title":"Flexbox Basics (Updated)"}'
```

### `DELETE /api/courses/[slug]/lessons/[lessonId]`

```bash
curl -X DELETE http://localhost:3000/api/courses/modern-css-layout/lessons/<lessonId> \
  -H "Cookie: studynest_session=..." -H "Origin: http://localhost:3000"
```

`200` with `{ "lessonId": "..." }`.

### `PATCH /api/courses/[slug]/lessons/reorder`

Atomically reorders every lesson in an authorised course. See
`docs/DATABASE.md` "Atomic lesson reordering" for the transactional
strategy.

- **Body**: `{ "lessonIds": ["id-3", "id-1", "id-2"] }` - the **complete**, exact set of the course's current lesson ids, in the desired final order.
- **Rejected with `400 INVALID_REQUEST`**: a duplicate id in the list, a missing lesson, or any id that doesn't belong to this course. On rejection, the existing order is **completely unchanged** - the whole operation is one transaction; there is no partial reorder.

```bash
curl -X PATCH http://localhost:3000/api/courses/modern-css-layout/lessons/reorder \
  -H "Cookie: studynest_session=..." -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"lessonIds":["lessonId2","lessonId1"]}'
```

`200` with the full, freshly-ordered lesson list.

### `GET /api/instructor/courses`

The verified instructor's own courses, including drafts.

- **Access**: `INSTRUCTOR` only. `403` for anyone else (including admins, who use the next endpoint instead), `401` for no session.

```bash
curl http://localhost:3000/api/instructor/courses -H "Cookie: studynest_session=..."
```

### `GET /api/admin/courses`

Every course on the platform, including drafts, with its owning
instructor's name.

- **Access**: `ADMIN` only.

```bash
curl http://localhost:3000/api/admin/courses -H "Cookie: studynest_session=..."
```

---

## 13. Administrator course creation

Not implemented: administrators manage existing instructor-authored
courses (read, edit, publish/unpublish, delete, across every
instructor) but do not author brand-new courses under their own
session. Doing so properly would need a dedicated "assign to instructor"
step with its own validation (confirming the selected user actually
holds the `INSTRUCTOR` role) - a genuinely separate feature from
everything else in this document, and one the official Day 3
assignment does not require. `POST /api/courses` is deliberately
`INSTRUCTOR`-only; an admin calling it gets `403 FORBIDDEN`.
