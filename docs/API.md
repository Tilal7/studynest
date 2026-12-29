# StudyNest API (Day 5)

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

| Code                     | HTTP status | Meaning                                                                                                                                                                                                                                                 |
| ------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VALIDATION_ERROR`       | 400         | Input failed Zod validation - see `fieldErrors`.                                                                                                                                                                                                        |
| `INVALID_REQUEST`        | 400         | Malformed JSON, wrong Content-Type, body too large, or a structurally invalid request (e.g. a reorder list that doesn't match the course's actual lessons).                                                                                             |
| `UNAUTHENTICATED`        | 401         | No valid session cookie.                                                                                                                                                                                                                                |
| `FORBIDDEN`              | 403         | Authenticated, but the wrong role, not the resource's owner, or a rejected cross-origin/missing-Origin mutation.                                                                                                                                        |
| `COURSE_NOT_FOUND`       | 404         | The course doesn't exist, **or** it's a draft this actor isn't allowed to see (these are deliberately indistinguishable - see §6).                                                                                                                      |
| `LESSON_NOT_FOUND`       | 404         | The lesson doesn't exist in the specified course (including a real lesson id that belongs to a _different_ course).                                                                                                                                     |
| `NOT_FOUND`              | 404         | Day 6: a generic "not found" for non-course resources - currently only the cover-image delivery route (see §19), which deliberately avoids `COURSE_NOT_FOUND`'s course-specific wording for an image that may be missing for several different reasons. |
| `CONFLICT`               | 409         | The resource changed or was removed between an authorization check and the write that depended on it; Day 6 also uses this for a blocked role transition (last administrator, or an incompatible instructor/student relationship - see §20).            |
| `PAYLOAD_TOO_LARGE`      | 413         | Day 6: an uploaded cover image (or the enclosing multipart request) exceeds the documented size ceiling.                                                                                                                                                |
| `UNSUPPORTED_MEDIA_TYPE` | 415         | Day 6: the uploaded file's signature, decoded format, or frame count isn't an accepted static JPEG/PNG/WebP image.                                                                                                                                      |
| `INTERNAL_ERROR`         | 500         | An unexpected server failure. Never contains a stack trace, SQL, or any internal detail - logged server-side, generic message to the client.                                                                                                            |

### HTTP status codes used

`200` (read/update/delete/reorder/publish/role-change success), `201`
(created), `400`, `401`, `403`, `404`, `409`, `413`, `415`, `500`.
Deletion returns `200` with a small confirmation body
(`{ "slug": "..." }` or `{ "lessonId": "..." }`), not `204` - chosen
for symmetry with every other endpoint's `{success,data}` envelope, and
consistently tested as such (never a bare `200` masking a failed
operation - a failure is always a `success:false` body with a
4xx/5xx status).

## 6. Role and ownership policy

| Actor              | Can do                                                                                                                                                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Guest (no session) | Read published course summaries/details and lesson outlines. Any write → `401`.                                                                                                                                                                                                                  |
| Student            | Same reads as a guest. Any write → `403`. (Enrolment-gated full lesson content is Day 4 - see §10.)                                                                                                                                                                                              |
| Instructor         | Create courses under their own identity. Read/manage their **own** courses (draft or published) and their lessons. Read published courses/outlines from everyone else, same as a guest. Writing to another instructor's course → `404` if it's their draft, `403` if it's published (see below). |
| Administrator      | Read and manage **every** course and lesson, draft or published. Cannot create a course under their own session (see §14) - only instructors author new courses.                                                                                                                                 |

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

## 10. Entitlement composition (Day 4)

Full lesson content - via `GET /api/courses/[slug]/lessons`, the lesson
player, completion mutations, and curriculum navigation - is governed
by one rule, applied in this exact order, everywhere:

1. **Course visibility (`assertCanView`) is always the outer gate.** A
   `DRAFT` course is invisible (concealing `404`) to everyone except its
   owning instructor or an admin, regardless of any enrolment record
   that might exist. An existing enrolment **never** overrides
   publication state.
2. **Then**, full content is granted to: the owning instructor; an
   admin; or a `STUDENT` with a verified enrolment in that specific
   course, while it remains `PUBLISHED`.
3. Everyone else gets the outline only - `id`, `title`, `position`.
   Never `content` or `videoUrl`.

Publication state is re-checked on every request, not cached from an
earlier read: unpublishing a course mid-session immediately blocks
further full-content reads and completion mutations for a previously
enrolled student (they get back `404 COURSE_NOT_FOUND`, identical to a
course that never existed), while their already-recorded
`LessonCompletion` rows are untouched and reappear the moment the
course is republished. See `src/server/services/lesson-service.ts`
(`hasFullLessonAccess`, `getLessonForLearner`) and
`tests/integration/lesson-entitlement.test.ts`.

An authorised course slug can never be combined with a foreign lesson
id to read or mutate the wrong lesson - every lesson lookup is scoped
by `(lessonId, courseId)` together (`lessonRepository.findByIdInCourse`),
the same closed bypass Day 3 already established for lesson edits.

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

Every endpoint below follows the same structure: purpose, access/
ownership, parameters and request fields, one example request, the
**actual** example success response (not a prose description of its
shape), and every status code the endpoint can actually return with
the condition that produces it.

### `GET /api/courses`

Public catalogue - published courses only, with search, category/level
filters, sorting and pagination (Day 5). This is documented in full here
because it's the one endpoint StudyNest's discovery experience is built
on - the homepage calls the exact same `searchPublishedCourses` service
function, never a second, parallel query.

- **Access**: public. No ownership check (nothing here is owner-scoped).

#### Query parameters

| Parameter  | Accepted values                                                        | Default    |
| ---------- | ---------------------------------------------------------------------- | ---------- |
| `search`   | Any string, 1-100 characters after trimming                            | none       |
| `category` | `DEVELOPMENT`, `DESIGN`, `DATA_SCIENCE`, `BUSINESS` (case-insensitive) | none (all) |
| `level`    | `BEGINNER`, `INTERMEDIATE`, `ADVANCED` (case-insensitive)              | none (all) |
| `sort`     | `newest`, `price-asc`, `price-desc`, `title-asc` (case-insensitive)    | `newest`   |
| `page`     | A positive whole number (`1`, `2`, …)                                  | `1`        |

`category`/`level`/`sort` accept the canonical uppercase (or
documented-lowercase) enum form case-insensitively - `?category=BUSINESS`
and `?category=business` both resolve to the same filter, and an
existing bookmarked uppercase URL from an earlier day keeps working
unchanged (`src/lib/course-filters.ts`, `matchCaseInsensitive`).

#### Search semantics

`search` matches **case-insensitively** against **both** `title` and
`description` (an `OR` of the two, combined with every other filter via
`AND` - never one single `OR` across everything). Matching is literal
substring matching: a `%` or `_` in the search term matches only that
literal character, never a SQL wildcard - verified empirically against
this project's actual better-sqlite3 adapter (`PrismaBetterSqlite3`
does **not** escape `contains()`'s generated `LIKE` pattern itself, so
this project builds the query with a manually-escaped, parameterised
`LIKE ... ESCAPE '\'` instead - see `courseRepository.searchPublished`
for the exact implementation and
`tests/integration/course-discovery.test.ts` for the regression that
proves a bare `%`/`_` does not match every course). Case-insensitivity
relies on SQLite's own default `LIKE` behaviour (ASCII case-folding) -
**not** Postgres's `mode: "insensitive"`, which this SQLite datasource
does not support and which this project does not claim to implement.
Non-ASCII/Unicode case-folding (e.g. `İ`/`i`, `é`/`É` in some locales)
is a known, documented limitation, not silently promised.

Apostrophes, backslashes, and SQL-injection-shaped input are all
treated as ordinary literal data - every value is bound as a query
parameter, never concatenated into the SQL string, and the sort
expression is chosen from a fixed, hand-written allowlist keyed by the
validated `sort` value, never built from client input.

#### Combined filters

The query is always `status = PUBLISHED AND (search-OR-clause, if any)
AND (category, if any) AND (level, if any)` - optional conditions are
appended only when actually present, never folded into one big `OR`.
Draft courses are excluded from both the results and the `totalResults`
count unconditionally, regardless of any filter combination.

#### Sorting

| `sort`       | Order                                       | Tie-breaker    |
| ------------ | ------------------------------------------- | -------------- |
| `newest`     | `createdAt` descending                      | `id` ascending |
| `price-asc`  | `priceCents` ascending (free courses first) | `id` ascending |
| `price-desc` | `priceCents` descending                     | `id` ascending |
| `title-asc`  | `title` ascending                           | `id` ascending |

Every ordering includes `id` as a deterministic tie-breaker, so two
courses with an identical price/title/`createdAt` sort in a stable,
repeatable order across requests, never drifting. `title-asc` uses
SQLite's built-in **NOCASE** collation, which case-folds the ASCII
A-Z/a-z range before comparing - "apple" and "Apple" sort together by
letter, rather than every uppercase-first title sorting before every
lowercase-first one. This is still not a locale-aware collation -
accented Latin characters and non-ASCII scripts are not case-folded by
`NOCASE`, the same documented limitation as search. Sorting is applied
to the entire filtered result set before pagination, never only within
one page.

#### Pagination

Fixed page size of **9**. Response includes a `pagination` object
alongside the existing `courses` array:

```json
{
  "page": 1,
  "pageSize": 9,
  "totalResults": 21,
  "totalPages": 3,
  "hasPreviousPage": false,
  "hasNextPage": true
}
```

`totalPages` is `0` only when `totalResults` is `0` (no results is zero
pages of zero, not one empty page). A **valid but out-of-range** page
(e.g. `page=50` when only 3 pages exist) is clamped to the last real
page and returns `200` with that page's real data and the corrected
`page` in the response - it is never rejected and never returns an
empty array when real results exist on an earlier page. A **malformed**
page value (see below) is a `400`, which is the actual distinction
this API draws between "wrong" and "out of range."

**This API never changes the requested `page` parameter itself** - it
has no address bar to correct, so it simply returns the corrected data
and the actual effective page in the `pagination` object, leaving the
caller to notice the difference if it matters to them. The
server-rendered catalogue page is different: because a human can
refresh, share, or press Back on that URL, it issues a redirect to the
canonical `?page=N` the instant a clamp occurs, so the address bar never
silently disagrees with what's on screen. A zero-result query never
triggers this redirect - the requested page is left exactly as given,
since there is no "real" page to correct it to.

#### Invalid-parameter handling (strict - this endpoint)

| Input                                               | Result                                                                                  |
| --------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Missing `search`/`category`/`level`/`sort`/`page`   | Documented default used                                                                 |
| `search=` or whitespace-only                        | Treated as "no search", not an error                                                    |
| `search` over 100 characters                        | `400 INVALID_REQUEST`                                                                   |
| Unknown `category`/`level`/`sort`                   | `400 INVALID_REQUEST`                                                                   |
| `page=0`, `page=-1`, `page=1.5`, `page=2abc`        | `400 INVALID_REQUEST` (strict digits-only parsing - never a partial `parseInt` accept)  |
| `page` beyond the documented ceiling (100,000)      | `400 INVALID_REQUEST`                                                                   |
| A valid page beyond the actual result set           | `200`, clamped to the last real page (see above)                                        |
| Repeated query parameter (`?category=A&category=B`) | Only the first value is used (the web platform's own `URLSearchParams.get()` behaviour) |
| Percent-encoded characters                          | Decoded automatically by the platform before parsing                                    |

**The server-rendered homepage uses a separate, deliberately lenient
parser** (`normalizeBrowserCourseDiscoveryQuery`) for the exact same
parameters: every case above that this API rejects with `400` is
instead silently recovered to the closest sensible default on the
homepage (unknown category → no filter, malformed page → page 1,
overlong search → truncated) - a stale bookmark or a hand-edited URL
never produces an error page for a human visitor. Both parsers share
one case-insensitive matching helper and one set of documented
defaults; only the failure behaviour differs, by design.

```bash
curl "http://localhost:3000/api/courses?search=python&category=DATA_SCIENCE&level=BEGINNER&sort=price-asc&page=1"
```

```json
{
  "success": true,
  "data": {
    "courses": [
      {
        "id": "cm3abc123",
        "title": "Python for Data Analysis",
        "slug": "python-for-data-analysis",
        "description": "Hands-on Python for working with real datasets: pandas DataFrames, cleaning messy data, and the grouping and aggregation operations behind most analysis work.",
        "category": "DATA_SCIENCE",
        "level": "BEGINNER",
        "priceCents": 5400,
        "instructorName": "Hannah Whitfield",
        "lessonCount": 5,
        "createdAt": "2026-12-20T07:46:28.382Z",
        "cover": { "key": "a1b2c3d4-...-....webp", "width": 1200, "height": 675 }
      }
    ],
    "pagination": {
      "page": 1,
      "pageSize": 9,
      "totalResults": 1,
      "totalPages": 1,
      "hasPreviousPage": false,
      "hasNextPage": false
    }
  }
}
```

The equivalent browser URL,
`http://localhost:3000/?search=python&category=DATA_SCIENCE&level=BEGINNER&sort=price-asc`,
renders the identical single result on the homepage (both verified
directly against the seeded dataset while writing this section).

**Day 6**: `cover` is `null` for a course with no cover image set -
render the branded placeholder, not an error or a broken image. When
present, build the actual image URL as
`/api/courses/{slug}/cover/{cover.key}` (§18) - `key` is a storage
identifier, never a URL by itself, and doubles as its own cache-busting
version (a replacement always gets a brand-new key).

| Status | Code              | When                                                                  |
| ------ | ----------------- | --------------------------------------------------------------------- |
| 200    | -                 | Always, on success (including an empty `courses: []` for no matches). |
| 400    | `INVALID_REQUEST` | Any malformed parameter per the table above.                          |

#### Performance notes

`category`/`level`/`status` each have an existing index
(`docs/DATABASE.md`); the search condition is a `LIKE` substring match,
which genuinely requires scanning candidate rows - no ordinary B-tree
index makes an arbitrary `contains()` query constant-time, and this
document does not claim otherwise. At this project's realistic scale
(dozens of courses), that scan is not a measurable concern; a
dedicated full-text index or external search service would be
disproportionate to add for it. Instructor name and lesson count are
fetched via a single joined query (plus a `(SELECT COUNT...)`
subquery) per discovery request - never N+1 per-course lookups.

The count query and the page-of-rows query share the exact same
`WHERE` clause and run inside one `prisma.$transaction([...])` (not two
independent queries raced via `Promise.all`), so they read a single
consistent snapshot - a course being published or unpublished by a
concurrent request can no longer land between the two statements and
produce a `totalResults` that disagrees with the actual page of rows
returned alongside it.

### `POST /api/courses`

Creates a new `DRAFT` course owned by the authenticated instructor.

- **Access**: `INSTRUCTOR` only (not even an admin - see §14).
- **Ownership**: the created course is owned by whoever is authenticated; there is no way to specify a different owner.
- **Request fields**: `title` (string, 5-100 chars, trimmed), `description` (string, 20-2000 chars), `category` (`DEVELOPMENT`\|`DESIGN`\|`DATA_SCIENCE`), `level` (`BEGINNER`\|`INTERMEDIATE`\|`ADVANCED`), `priceCents` (integer, 0-1,000,000). No other field is accepted - `instructorId`, `status`, `id`, `publishedAt`, etc. all fail validation (`.strict()` schema) rather than being silently dropped.

```bash
curl -X POST http://localhost:3000/api/courses \
  -H "Cookie: studynest_session=..." -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"title":"Modern CSS Layout","description":"A practical course on Flexbox and Grid for real layouts.","category":"DEVELOPMENT","level":"INTERMEDIATE","priceCents":4900}'
```

```json
{
  "success": true,
  "data": {
    "id": "cm3def456",
    "title": "Modern CSS Layout",
    "slug": "modern-css-layout",
    "description": "A practical course on Flexbox and Grid for real layouts.",
    "category": "DEVELOPMENT",
    "level": "INTERMEDIATE",
    "priceCents": 4900,
    "instructorId": "cm3ghi789",
    "instructorName": "Hannah Whitfield",
    "lessonCount": 0,
    "status": "DRAFT",
    "publishedAt": null,
    "createdAt": "2026-12-23T14:02:11.000Z",
    "updatedAt": "2026-12-23T14:02:11.000Z"
  }
}
```

| Status | Code               | When                                                                                       |
| ------ | ------------------ | ------------------------------------------------------------------------------------------ |
| 201    | -                  | Course created.                                                                            |
| 400    | `VALIDATION_ERROR` | A field is missing, out of range, or an unexpected field (e.g. `instructorId`) is present. |
| 400    | `INVALID_REQUEST`  | Malformed JSON, wrong Content-Type, or body too large.                                     |
| 401    | `UNAUTHENTICATED`  | No valid session cookie.                                                                   |
| 403    | `FORBIDDEN`        | Caller is a student, or an admin (admins don't author courses - §14).                      |
| 403    | `FORBIDDEN`        | Missing/mismatched `Origin` header (§4).                                                   |
| 409    | `CONFLICT`         | Exhausted 25 slug-collision retry attempts (practically never).                            |

### `GET /api/courses/[slug]`

Course detail, shaped by the actor's permissions (§6, §7).

- **Access**: public for a published course; owner or admin for a draft.
- **Path parameters**: `slug`.

```bash
curl http://localhost:3000/api/courses/modern-css-layout
```

```json
{
  "success": true,
  "data": {
    "id": "cm3def456",
    "title": "Modern CSS Layout",
    "slug": "modern-css-layout",
    "description": "A practical course on Flexbox and Grid for real layouts.",
    "category": "DEVELOPMENT",
    "level": "INTERMEDIATE",
    "priceCents": 4900,
    "instructorId": "cm3ghi789",
    "instructorName": "Hannah Whitfield",
    "lessonCount": 2,
    "status": "PUBLISHED",
    "publishedAt": "2026-12-23T14:05:00.000Z",
    "createdAt": "2026-12-23T14:02:11.000Z",
    "updatedAt": "2026-12-23T14:05:00.000Z"
  }
}
```

| Status | Code               | When                                                        |
| ------ | ------------------ | ----------------------------------------------------------- |
| 200    | -                  | Course is published, or the actor is its owner or an admin. |
| 404    | `COURSE_NOT_FOUND` | No such slug, or it's a draft this actor can't see (§6).    |

### `PATCH /api/courses/[slug]`

Updates permitted fields on an authorised course. Omitted fields are
left unchanged; the slug, status, and ownership are never touched here.

- **Access**: the owning instructor, or any admin.
- **Request fields**: any non-empty subset of `title`, `description`, `category`, `level`, `priceCents` (same validation as creation).

```bash
curl -X PATCH http://localhost:3000/api/courses/modern-css-layout \
  -H "Cookie: studynest_session=..." -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"priceCents":5900}'
```

```json
{
  "success": true,
  "data": {
    "id": "cm3def456",
    "title": "Modern CSS Layout",
    "slug": "modern-css-layout",
    "description": "A practical course on Flexbox and Grid for real layouts.",
    "category": "DEVELOPMENT",
    "level": "INTERMEDIATE",
    "priceCents": 5900,
    "instructorId": "cm3ghi789",
    "instructorName": "Hannah Whitfield",
    "lessonCount": 2,
    "status": "PUBLISHED",
    "publishedAt": "2026-12-23T14:05:00.000Z",
    "createdAt": "2026-12-23T14:02:11.000Z",
    "updatedAt": "2026-12-23T14:10:00.000Z"
  }
}
```

| Status | Code               | When                                                                                                                                     |
| ------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 200    | -                  | Updated.                                                                                                                                 |
| 400    | `VALIDATION_ERROR` | Empty body, or a submitted field fails its constraint.                                                                                   |
| 401    | `UNAUTHENTICATED`  | No valid session cookie.                                                                                                                 |
| 403    | `FORBIDDEN`        | Caller is a student; or a non-owning instructor and the course is **published** (§6); or a rejected cross-origin/missing-Origin request. |
| 404    | `COURSE_NOT_FOUND` | No such slug; or a non-owning instructor and the course is a **draft** (concealed - §6).                                                 |
| 409    | `CONFLICT`         | The course was deleted or reassigned between authorization and the write (rare).                                                         |

### `DELETE /api/courses/[slug]`

Deletes an authorised course. **Cascades to its lessons and student
enrolment records** at the database level (the existing Day 1
relational rule, unchanged) - the instructor UI's confirmation dialog
states this explicitly before the request is ever sent.

- **Access**: the owning instructor, or any admin.

```bash
curl -X DELETE http://localhost:3000/api/courses/modern-css-layout \
  -H "Cookie: studynest_session=..." -H "Origin: http://localhost:3000"
```

```json
{
  "success": true,
  "data": { "slug": "modern-css-layout" }
}
```

| Status | Code               | When                                                                                                                            |
| ------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 200    | -                  | Deleted.                                                                                                                        |
| 401    | `UNAUTHENTICATED`  | No valid session cookie.                                                                                                        |
| 403    | `FORBIDDEN`        | Caller is a student; or a non-owning instructor and the course is published; or a rejected cross-origin/missing-Origin request. |
| 404    | `COURSE_NOT_FOUND` | No such slug; or a non-owning instructor and the course is a draft.                                                             |
| 409    | `CONFLICT`         | Already deleted/reassigned by someone else moments earlier.                                                                     |

### `PATCH /api/courses/[slug]/publication`

Publishes or unpublishes an authorised course.

- **Access**: the owning instructor, or any admin.
- **Request fields**: `action` - `"PUBLISH"` or `"UNPUBLISH"`.

```bash
curl -X PATCH http://localhost:3000/api/courses/modern-css-layout/publication \
  -H "Cookie: studynest_session=..." -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"action":"PUBLISH"}'
```

```json
{
  "success": true,
  "data": {
    "id": "cm3def456",
    "title": "Modern CSS Layout",
    "slug": "modern-css-layout",
    "description": "A practical course on Flexbox and Grid for real layouts.",
    "category": "DEVELOPMENT",
    "level": "INTERMEDIATE",
    "priceCents": 5900,
    "instructorId": "cm3ghi789",
    "instructorName": "Hannah Whitfield",
    "lessonCount": 2,
    "status": "PUBLISHED",
    "publishedAt": "2026-12-23T14:15:00.000Z",
    "createdAt": "2026-12-23T14:02:11.000Z",
    "updatedAt": "2026-12-23T14:15:00.000Z"
  }
}
```

Publishing sets `publishedAt` to now; unpublishing clears it to `null`.
Both are idempotent in effect - publishing an already-published course
simply refreshes `publishedAt`; unpublishing an already-draft course is
a no-op on `status`. No minimum-lesson-count or other invented
prerequisite is enforced (deliberately - see `docs/QA_REPORT.md` for
why this scope was kept to exactly what the assignment asked for).

| Status | Code               | When                                                                                                                            |
| ------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 200    | -                  | Transition applied.                                                                                                             |
| 400    | `VALIDATION_ERROR` | `action` missing or not one of the two literal values.                                                                          |
| 401    | `UNAUTHENTICATED`  | No valid session cookie.                                                                                                        |
| 403    | `FORBIDDEN`        | Caller is a student; or a non-owning instructor and the course is published; or a rejected cross-origin/missing-Origin request. |
| 404    | `COURSE_NOT_FOUND` | No such slug; or a non-owning instructor and the course is a draft.                                                             |
| 409    | `CONFLICT`         | Changed/removed between authorization and the write.                                                                            |

### `GET /api/courses/[slug]/lessons`

Lesson list, shaped by the actor's permissions (§7).

- **Access**: same visibility as the parent course (§6).

```bash
curl http://localhost:3000/api/courses/modern-css-layout/lessons
```

Outline-only response (guest, student, or a non-owning instructor):

```json
{
  "success": true,
  "data": {
    "lessons": [
      { "id": "cm3lsn001", "title": "Flexbox Basics", "position": 1 },
      { "id": "cm3lsn002", "title": "CSS Grid for Complex Layouts", "position": 2 }
    ]
  }
}
```

Full response (the owning instructor, or an admin) - same request,
authenticated as the owner:

```json
{
  "success": true,
  "data": {
    "lessons": [
      {
        "id": "cm3lsn001",
        "title": "Flexbox Basics",
        "content": "An introduction to the flex container and item model.",
        "videoUrl": null,
        "position": 1,
        "courseId": "cm3def456",
        "createdAt": "2026-12-23T14:06:00.000Z",
        "updatedAt": "2026-12-23T14:06:00.000Z"
      }
    ]
  }
}
```

| Status | Code               | When                                                       |
| ------ | ------------------ | ---------------------------------------------------------- |
| 200    | -                  | Course is visible to this actor (outline or full, per §7). |
| 404    | `COURSE_NOT_FOUND` | Parent course doesn't exist or is a concealed draft.       |

### `POST /api/courses/[slug]/lessons`

Creates a lesson in an authorised course, appended at the end - the
server derives `position` inside one transaction with the insert
itself, never from the client, and never racily under concurrent
requests (§13 below).

- **Access**: the owning instructor, or any admin.
- **Request fields**: `title` (3-150 chars), `content` (10-20,000 chars), `videoUrl` (optional; `http`/`https` only - `javascript:`, `file:`, and every other scheme are rejected, since this value is only ever rendered as a link/`src` on the client and the server never fetches it).

```bash
curl -X POST http://localhost:3000/api/courses/modern-css-layout/lessons \
  -H "Cookie: studynest_session=..." -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"title":"Flexbox Basics","content":"An introduction to the flex container and item model."}'
```

```json
{
  "success": true,
  "data": {
    "id": "cm3lsn001",
    "title": "Flexbox Basics",
    "content": "An introduction to the flex container and item model.",
    "videoUrl": null,
    "position": 1,
    "courseId": "cm3def456",
    "createdAt": "2026-12-23T14:06:00.000Z",
    "updatedAt": "2026-12-23T14:06:00.000Z"
  }
}
```

| Status | Code               | When                                                                                                                            |
| ------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 201    | -                  | Lesson created at the end of the course.                                                                                        |
| 400    | `VALIDATION_ERROR` | A field is missing, out of range, or `videoUrl` uses a disallowed scheme.                                                       |
| 401    | `UNAUTHENTICATED`  | No valid session cookie.                                                                                                        |
| 403    | `FORBIDDEN`        | Caller is a student; or a non-owning instructor and the course is published; or a rejected cross-origin/missing-Origin request. |
| 404    | `COURSE_NOT_FOUND` | No such course slug; or a non-owning instructor and it's a draft.                                                               |

### `PATCH /api/courses/[slug]/lessons/[lessonId]`

Updates an authorised lesson. `position` is never accepted here -
reordering is the dedicated endpoint below. Scoped by **both** the
lesson id **and** the resolved course's id together, so a request
combining an instructor's own course slug with a lesson id that
actually belongs to a different course resolves to `404
LESSON_NOT_FOUND`, not a successful edit of someone else's lesson.

- **Access**: the owning instructor, or any admin.
- **Request fields**: any non-empty subset of `title`, `content`, `videoUrl`.

```bash
curl -X PATCH http://localhost:3000/api/courses/modern-css-layout/lessons/cm3lsn001 \
  -H "Cookie: studynest_session=..." -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"title":"Flexbox Basics (Updated)"}'
```

```json
{
  "success": true,
  "data": {
    "id": "cm3lsn001",
    "title": "Flexbox Basics (Updated)",
    "content": "An introduction to the flex container and item model.",
    "videoUrl": null,
    "position": 1,
    "courseId": "cm3def456",
    "createdAt": "2026-12-23T14:06:00.000Z",
    "updatedAt": "2026-12-23T14:20:00.000Z"
  }
}
```

| Status | Code               | When                                                                                                                            |
| ------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 200    | -                  | Updated.                                                                                                                        |
| 400    | `VALIDATION_ERROR` | Empty body, or a field fails its constraint.                                                                                    |
| 401    | `UNAUTHENTICATED`  | No valid session cookie.                                                                                                        |
| 403    | `FORBIDDEN`        | Caller is a student; or a non-owning instructor and the course is published; or a rejected cross-origin/missing-Origin request. |
| 404    | `COURSE_NOT_FOUND` | No such course slug; or a non-owning instructor and it's a draft.                                                               |
| 404    | `LESSON_NOT_FOUND` | The lesson id doesn't exist in **this** course - including a real lesson id that belongs to a different course.                 |

### `DELETE /api/courses/[slug]/lessons/[lessonId]`

- **Access**: the owning instructor, or any admin.

```bash
curl -X DELETE http://localhost:3000/api/courses/modern-css-layout/lessons/cm3lsn001 \
  -H "Cookie: studynest_session=..." -H "Origin: http://localhost:3000"
```

```json
{
  "success": true,
  "data": { "lessonId": "cm3lsn001" }
}
```

| Status | Code               | When                                                                                                                            |
| ------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| 200    | -                  | Deleted.                                                                                                                        |
| 401    | `UNAUTHENTICATED`  | No valid session cookie.                                                                                                        |
| 403    | `FORBIDDEN`        | Caller is a student; or a non-owning instructor and the course is published; or a rejected cross-origin/missing-Origin request. |
| 404    | `COURSE_NOT_FOUND` | No such course slug; or a non-owning instructor and it's a draft.                                                               |
| 404    | `LESSON_NOT_FOUND` | The lesson id doesn't exist in this course.                                                                                     |

### `PATCH /api/courses/[slug]/lessons/reorder`

Atomically reorders every lesson in an authorised course. See
`docs/DATABASE.md` "Atomic lesson reordering" for the transactional
strategy.

- **Access**: the owning instructor, or any admin.
- **Request fields**: `lessonIds` - the **complete**, exact set of the course's current lesson ids, as an array, in the desired final order.

```bash
curl -X PATCH http://localhost:3000/api/courses/modern-css-layout/lessons/reorder \
  -H "Cookie: studynest_session=..." -H "Content-Type: application/json" -H "Origin: http://localhost:3000" \
  -d '{"lessonIds":["cm3lsn002","cm3lsn001"]}'
```

```json
{
  "success": true,
  "data": {
    "lessons": [
      {
        "id": "cm3lsn002",
        "title": "CSS Grid for Complex Layouts",
        "content": "Two-dimensional layout with named grid areas.",
        "videoUrl": null,
        "position": 1,
        "courseId": "cm3def456",
        "createdAt": "2026-12-23T14:07:00.000Z",
        "updatedAt": "2026-12-23T14:25:00.000Z"
      },
      {
        "id": "cm3lsn001",
        "title": "Flexbox Basics (Updated)",
        "content": "An introduction to the flex container and item model.",
        "videoUrl": null,
        "position": 2,
        "courseId": "cm3def456",
        "createdAt": "2026-12-23T14:06:00.000Z",
        "updatedAt": "2026-12-23T14:25:00.000Z"
      }
    ]
  }
}
```

| Status | Code               | When                                                                                                                                                            |
| ------ | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 200    | -                  | Reordered; response is the full, freshly-ordered lesson list.                                                                                                   |
| 400    | `VALIDATION_ERROR` | `lessonIds` missing, empty, or contains a duplicate id.                                                                                                         |
| 400    | `INVALID_REQUEST`  | The id set doesn't exactly match the course's actual lessons (missing one, or includes a foreign-course id) - rolled back completely, existing order untouched. |
| 401    | `UNAUTHENTICATED`  | No valid session cookie.                                                                                                                                        |
| 403    | `FORBIDDEN`        | Caller is a student; or a non-owning instructor and the course is published; or a rejected cross-origin/missing-Origin request.                                 |
| 404    | `COURSE_NOT_FOUND` | No such course slug; or a non-owning instructor and it's a draft.                                                                                               |

### `GET /api/instructor/courses`

The verified instructor's own courses, including drafts.

- **Access**: `INSTRUCTOR` only.

```bash
curl http://localhost:3000/api/instructor/courses -H "Cookie: studynest_session=..."
```

```json
{
  "success": true,
  "data": {
    "courses": [
      {
        "id": "cm3def456",
        "title": "Modern CSS Layout",
        "slug": "modern-css-layout",
        "category": "DEVELOPMENT",
        "level": "INTERMEDIATE",
        "priceCents": 5900,
        "status": "PUBLISHED",
        "publishedAt": "2026-12-23T14:15:00.000Z",
        "lessonCount": 2,
        "enrollmentCount": 0,
        "createdAt": "2026-12-23T14:02:11.000Z"
      }
    ]
  }
}
```

| Status | Code              | When                                                                       |
| ------ | ----------------- | -------------------------------------------------------------------------- |
| 200    | -                 | Always, for an instructor (including an empty list).                       |
| 401    | `UNAUTHENTICATED` | No valid session cookie.                                                   |
| 403    | `FORBIDDEN`       | Caller is a student or an admin (admins use `/api/admin/courses` instead). |

### `GET /api/admin/courses`

Every course on the platform, including drafts, with its owning
instructor's name.

- **Access**: `ADMIN` only.

```bash
curl http://localhost:3000/api/admin/courses -H "Cookie: studynest_session=..."
```

```json
{
  "success": true,
  "data": {
    "courses": [
      {
        "id": "cm3def456",
        "title": "Modern CSS Layout",
        "slug": "modern-css-layout",
        "category": "DEVELOPMENT",
        "level": "INTERMEDIATE",
        "priceCents": 5900,
        "status": "PUBLISHED",
        "publishedAt": "2026-12-23T14:15:00.000Z",
        "lessonCount": 2,
        "enrollmentCount": 0,
        "createdAt": "2026-12-23T14:02:11.000Z",
        "instructorId": "cm3ghi789",
        "instructorName": "Hannah Whitfield"
      }
    ]
  }
}
```

| Status | Code              | When                                            |
| ------ | ----------------- | ----------------------------------------------- |
| 200    | -                 | Always, for an admin (including an empty list). |
| 401    | `UNAUTHENTICATED` | No valid session cookie.                        |
| 403    | `FORBIDDEN`       | Caller is not an admin.                         |

## 13. Concurrency: appending a lesson

`POST .../lessons` computes the new lesson's `position` (current
maximum + 1) and inserts it in **one** database transaction, not a
separate read followed by a separate write. Two requests appending a
lesson to the _same_ course at the same time would otherwise both read
the same current maximum and both attempt to insert the same next
position - the second losing to the `@@unique([courseId, position])`
constraint with a raw, unhandled error. Wrapping both steps in one
`$transaction` relies on the same serialization
`login-attempt-repository.ts`'s brute-force-lockout logic already
depends on and is tested against (SQLite's busy-timeout queues the
second transaction behind the first rather than interleaving them), so
the second request's read of "current maximum" only ever happens after
the first has fully committed. Verified directly with 8 concurrent
append requests against the same course
(`tests/integration/lesson-management.test.ts`) - every request
succeeds, and the 8 resulting lessons have 8 distinct, sequential
positions.

---

## 14. Administrator course creation

Not implemented: administrators manage existing instructor-authored
courses (read, edit, publish/unpublish, delete, across every
instructor) but do not author brand-new courses under their own
session. Doing so properly would need a dedicated "assign to instructor"
step with its own validation (confirming the selected user actually
holds the `INSTRUCTOR` role) - a genuinely separate feature from
everything else in this document, and one the official Day 3
assignment does not require. `POST /api/courses` is deliberately
`INSTRUCTOR`-only; an admin calling it gets `403 FORBIDDEN`.

---

## 15. Enrolment and completion endpoints (Day 4)

### `POST /api/courses/[slug]/enroll`

Enrols the current student in a published course. Free and paid
courses take the identical path - **no payment data is collected
anywhere in this project**; `priceCents` is purely informational.

- **Access**: `STUDENT` only.
- **Idempotent**: already-enrolled returns `200` with
  `alreadyEnrolled: true` and the existing enrolment's current
  progress - not an error, not a duplicate row.

```json
{
  "success": true,
  "data": {
    "enrollmentId": "cm4abc123",
    "courseId": "cm3def456",
    "courseSlug": "modern-css-layout",
    "alreadyEnrolled": false,
    "enrolledAt": "2026-12-25T10:00:00.000Z",
    "progress": 0,
    "completedLessonCount": 0,
    "totalLessonCount": 5
  }
}
```

| Status | Code               | When                                                                                                                                                          |
| ------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 201    | -                  | A brand-new enrolment was created.                                                                                                                            |
| 200    | -                  | The student was already enrolled; the existing enrolment is returned.                                                                                         |
| 401    | `UNAUTHENTICATED`  | No valid session cookie.                                                                                                                                      |
| 403    | `FORBIDDEN`        | Caller is not a `STUDENT`.                                                                                                                                    |
| 404    | `COURSE_NOT_FOUND` | The slug doesn't resolve to a course this student can see, or the course was unpublished in the instant between the visibility check and the write (see §16). |

### `GET /api/student/enrollments`

The verified student's own enrolments, with progress derived fresh on
every call - never the legacy `Enrollment.progress` column (see
`docs/DATABASE.md` "Progress derivation").

- **Access**: `STUDENT` only.

```json
{
  "success": true,
  "data": {
    "enrollments": [
      {
        "id": "cm4abc123",
        "progress": 40,
        "completedLessonCount": 2,
        "enrolledAt": "2026-12-25T10:00:00.000Z",
        "course": {
          "id": "cm3def456",
          "title": "Modern CSS Layout",
          "slug": "modern-css-layout",
          "category": "DEVELOPMENT",
          "level": "INTERMEDIATE",
          "instructorName": "Hannah Whitfield",
          "lessonCount": 5
        }
      }
    ]
  }
}
```

| Status | Code              | When                                     |
| ------ | ----------------- | ---------------------------------------- |
| 200    | -                 | Always, for a student (including empty). |
| 401    | `UNAUTHENTICATED` | No valid session cookie.                 |
| 403    | `FORBIDDEN`       | Caller is not a `STUDENT`.               |

### `GET /api/courses/[slug]/lessons/[lessonId]/learn`

Everything the lesson player needs in one call: the lesson's full
content, its place in the course's existing position-ordered
curriculum (never re-sorted by lesson id), previous/next navigation
targets, and - for a real student, not a preview - completion state
and freshly-derived progress. Governed entirely by the entitlement
composition in §10. Always `Cache-Control: private, no-store` - never
served from a shared cache.

```json
{
  "success": true,
  "data": {
    "course": {
      "id": "cm3def456",
      "slug": "modern-css-layout",
      "title": "Modern CSS Layout"
    },
    "lesson": {
      "id": "cm4lesson1",
      "title": "Flexbox Fundamentals",
      "content": "…",
      "videoUrl": null,
      "position": 1,
      "courseId": "cm3def456",
      "createdAt": "…",
      "updatedAt": "…"
    },
    "isPreview": false,
    "enrollmentId": "cm4abc123",
    "curriculum": [
      {
        "id": "cm4lesson1",
        "title": "Flexbox Fundamentals",
        "position": 1,
        "completed": true
      }
    ],
    "previousLessonId": null,
    "nextLessonId": "cm4lesson2",
    "completedLessonCount": 2,
    "totalLessonCount": 5,
    "progress": 40
  }
}
```

| Status | Code               | When                                                                                                                                                       |
| ------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 200    | -                  | Owner/admin preview, or an enrolled student on a published course.                                                                                         |
| 403    | `FORBIDDEN`        | Authenticated but neither owner/admin nor an eligible student (e.g. the course is draft and caller isn't owner/admin, handled as 404 instead - see below). |
| 403    | `NOT_ENROLLED`     | A `STUDENT` with no enrolment in this course.                                                                                                              |
| 404    | `COURSE_NOT_FOUND` | Concealed draft, or the slug doesn't exist.                                                                                                                |
| 404    | `LESSON_NOT_FOUND` | The lesson id doesn't belong to this course (or doesn't exist).                                                                                            |

### `PUT /api/courses/[slug]/lessons/[lessonId]/completion`

Sets one lesson's completion to the requested **desired state**
(`completed: true`/`false`) - not a toggle, so a duplicate click or a
retried request lands on the same state rather than flipping it.
Returns the freshly recalculated, authoritative progress for the whole
course.

- **Access**: a `STUDENT` enrolled in the course. Owning
  instructors/admins get `403 FORBIDDEN` - preview never creates a
  completion record.
- **Body**: `{ "completed": true }` or `{ "completed": false }` -
  strictly validated; no other shape is accepted. The client can never
  send a percentage or a count (see `docs/DATABASE.md` "Progress
  derivation").

```json
{
  "success": true,
  "data": {
    "lessonId": "cm4lesson1",
    "completed": true,
    "completedLessonCount": 3,
    "totalLessonCount": 5,
    "progress": 60
  }
}
```

| Status | Code               | When                                                        |
| ------ | ------------------ | ----------------------------------------------------------- |
| 200    | -                  | Completion set (or already at that state - idempotent).     |
| 401    | `UNAUTHENTICATED`  | No valid session cookie.                                    |
| 403    | `FORBIDDEN`        | Caller is not a `STUDENT` (owner/admin preview included).   |
| 403    | `NOT_ENROLLED`     | A `STUDENT` with no enrolment in this course.               |
| 404    | `COURSE_NOT_FOUND` | Concealed draft, or the course was unpublished mid-session. |
| 404    | `LESSON_NOT_FOUND` | The lesson id doesn't belong to this course.                |
| 400    | `VALIDATION_ERROR` | Body isn't exactly `{ completed: boolean }`.                |

All three mutating endpoints above reuse the same
`assertTrustedOrigin`/`parseJsonBody` helpers as every Day 3 mutation -
no separate CSRF policy was introduced for Day 4.

## 16. Concurrency: enrolment and completion (Day 4)

**Enrolment.** `enrollInCourse` re-checks the course's current
publication status inside the same transaction as the `Enrollment`
insert (`enrollmentRepository.createIfCoursePublished`), so a course
unpublished in the window between the request's earlier visibility
check and the actual write cannot be enrolled into. A simultaneous
double-enrol (two requests for the same student+course at once) is
resolved via the existing `@@unique([studentId, courseId])` constraint:
the loser's insert throws Prisma's `P2002`, which is re-fetched and
returned as an `alreadyEnrolled: true` success rather than an error.
The **better-sqlite3 driver adapter reports the colliding field(s) at
`error.meta.driverAdapterError.cause.constraint.fields`**, not the
`target` array the library engine uses - the exact Day 3 slug-retry
gotcha, now centralised in `src/lib/db/unique-constraint.ts` and reused
by both enrolment and completion. Verified with 5 concurrent enrolment
requests from the same student (`tests/integration/enrollment-service.test.ts`)

- all 5 succeed, exactly one `Enrollment` row exists.

**Completion.** `setLessonCompletion` uses the same desired-state
create/delete pattern - `create` catching the unique-constraint
collision as "already complete", `deleteMany` already being naturally
idempotent - so two concurrent "mark complete" requests for the same
lesson never produce two rows or a crash, and progress is always
recomputed fresh from the current row count, never incremented or
decremented in place.

---

## 17. Day 5: catalogue discovery (implemented)

Search, combined category/level filters, four sorting options, and
server-side pagination are documented in full in §12
(`GET /api/courses`) and §10 ("Entitlement composition" stays Day 4's
section; discovery has no entitlement concerns - the catalogue is
public by definition). The fourth category, `BUSINESS`, is a Day 5
addition - see `docs/DATABASE.md` "Day 5: BUSINESS category migration"
for the database-level change this required.

## 18. Day 6: course cover images and administration (implemented)

Day 6 adds secure course cover-image management and a functional
administrative workspace. Full design rationale lives in
`docs/UPLOADS.md` and `docs/ADMIN.md`; this section documents the
actual request/response contracts.

### `POST /api/courses/[slug]/cover`

Uploads or replaces the owned (or, for admins, any) course's cover
image.

- **Access**: the owning instructor or an administrator (same ownership
  policy as every other course write - §6).
- **Request**: `multipart/form-data` with one file field named `cover`.
- **Limits**: 2,097,152 bytes (2 MiB) exact, JPEG/PNG/WebP only,
  verified by binary signature and actual decode, not file extension or
  declared `Content-Type` - see `docs/UPLOADS.md` for the full
  validation pipeline. The request body is read with a hard byte
  ceiling enforced while streaming, not only via `Content-Length`.
- **Response**: `200` with `{ "cover": { "key": "...", "width": 1200,
"height": 675 } }`.

```bash
curl -X POST http://localhost:3000/api/courses/python-for-data-analysis/cover \
  -H "Origin: http://localhost:3000" \
  -b cookies.txt \
  -F "cover=@./cover.webp"
```

| Condition                                    | Result                                                |
| -------------------------------------------- | ----------------------------------------------------- |
| No `cover` field, or more than one           | `400 INVALID_REQUEST`                                 |
| Wrong Content-Type (not multipart/form-data) | `400 INVALID_REQUEST`                                 |
| Empty file                                   | `400 INVALID_REQUEST`                                 |
| File (or request body) over the size ceiling | `413 PAYLOAD_TOO_LARGE`                               |
| Not a recognised JPEG/PNG/WebP signature     | `415 UNSUPPORTED_MEDIA_TYPE`                          |
| Signature/decoded-format mismatch            | `415 UNSUPPORTED_MEDIA_TYPE`                          |
| Animated/multi-frame image                   | `415 UNSUPPORTED_MEDIA_TYPE`                          |
| Decoded dimensions exceed 16 megapixels      | `400 INVALID_REQUEST`                                 |
| Corrupted/truncated image data               | `400 INVALID_REQUEST`                                 |
| Non-owning instructor                        | `403 FORBIDDEN`                                       |
| Nonexistent course slug                      | `404 COURSE_NOT_FOUND`                                |
| Course deleted/reassigned concurrently       | `409 CONFLICT` (the newly-written file is cleaned up) |

### `DELETE /api/courses/[slug]/cover`

Removes the owned (or, for admins, any) course's cover, restoring the
branded placeholder. A no-op (not an error) when the course already has
no cover. Same ownership policy as above. Returns `200` with
`{ "removed": true }`.

### `GET /api/courses/[slug]/cover/[key]`

Serves the processed cover image itself.

- Verifies `key` matches the course's current `coverKey` exactly.
- Enforces the course's current publication visibility (§7): published
  covers are public; a draft's cover is visible only to its owner or an
  administrator.
- Every failure - wrong key, no cover set, nonexistent course,
  unauthorised draft access - is the same concealing `404 NOT_FOUND`.
- `Content-Type: image/webp`, `X-Content-Type-Options: nosniff`.
- `Cache-Control: private, no-store` on every response, published or
  draft - never held by a shared or browser cache. A storage key is
  itself a version (a replacement always mints a new one, so a given
  key's bytes never change), but a course's _public accessibility_ can
  change for the same key via unpublish without a new key being minted
  - a long-lived cache entry has no way to learn that, so bytes are
    never cached regardless of publication state. See
    `docs/UPLOADS.md` "Cache policy."

### `GET /api/admin/users`

Every user on the platform - `{ "users": [{ "id", "name", "email",
"role", "createdAt" }] }`. Never `passwordHash`, session tokens, or
login-attempt internals. **Access**: `ADMIN` only (`403 FORBIDDEN`
otherwise, `401 UNAUTHENTICATED` if not signed in).

### `PATCH /api/admin/users/[userId]/role`

Changes a user's role. **Access**: `ADMIN` only, re-checked against the
database at the moment of the call, not just the caller's session
snapshot.

```bash
curl -X PATCH http://localhost:3000/api/admin/users/<id>/role \
  -H "Origin: http://localhost:3000" -H "Content-Type: application/json" \
  -b cookies.txt -d '{"role":"INSTRUCTOR"}'
```

| Condition                                                 | Result                                                                                    |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Caller not signed in                                      | `401 UNAUTHENTICATED`                                                                     |
| Caller signed in but not currently `ADMIN`                | `403 FORBIDDEN`                                                                           |
| `role` missing/invalid, or an unexpected extra field      | `400 VALIDATION_ERROR`                                                                    |
| Target user does not exist                                | `404 NOT_FOUND`                                                                           |
| Target is the caller themself                             | `403 FORBIDDEN`                                                                           |
| Requested role equals the target's current role           | `200` (no-op; no write, no session revocation)                                            |
| Target is an `INSTRUCTOR` who still owns a course         | `409 CONFLICT`                                                                            |
| Target is a `STUDENT` with an active enrolment            | `409 CONFLICT`                                                                            |
| Target is the platform's last `ADMIN`                     | `409 CONFLICT`                                                                            |
| Target's role changed concurrently since it was last read | `409 CONFLICT`                                                                            |
| A genuine, permitted change                               | `200` with `{ "user": {...} }`; every existing session belonging to the target is revoked |

See `docs/ADMIN.md` for the full guard sequence and its rationale.

### `GET /api/admin/courses` (extended)

Unchanged endpoint, extended response fields: each course now also
includes `cover` (`{key,width,height}` or `null`), `updatedAt`,
`statusChangedAt`, and `statusChangedByName` (the display name of
whoever most recently changed its publication status, or `null` if it
never has been through this attribution path).

### `PATCH /api/courses/[slug]/publication` and `DELETE /api/courses/[slug]` (extended)

Unchanged contracts (§12), with one addition: a successful publication
change now also records `statusChangedAt`/`statusChangedById` from the
verified actor; a successful deletion now also best-effort removes the
course's cover file (§`UPLOADS.md`).

---

## 19. Day 7 readiness

Broader testing, error handling, and security hardening beyond what
Day 6 directly requires are explicitly **not** undertaken here, per the
brief's own instruction not to initiate a premature Day 7 refactor.
