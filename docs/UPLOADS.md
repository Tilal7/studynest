# Course cover images (Day 6)

How StudyNest accepts, validates, stores, and serves course cover
images. See `docs/API.md` for the exact request/response contracts and
`docs/DATABASE.md` for the schema fields this feature adds.

## Accepted formats and limits

- **Formats**: JPEG, PNG, WebP only - checked by binary signature
  (magic bytes), never by file extension or declared `Content-Type`
  alone.
- **Maximum upload size**: 2,097,152 bytes (2 MiB) exactly, enforced
  server-side. A client-side check in `CourseCoverUpload` gives earlier
  feedback but is explicitly not the security boundary.
- **Maximum decoded pixels**: 16,000,000 (16 megapixels), enforced via
  `sharp`'s own `limitInputPixels` at decode time - an image whose
  declared dimensions alone exceed this is rejected before any large
  allocation happens.
- **Output**: always re-encoded to static WebP, resized to at most 1200px
  wide (preserving aspect ratio, never upscaled), quality 82.
- **Animated/multi-frame input is rejected** (`metadata().pages > 1`) -
  this project only ever serves one static cover image per course.

## Validation pipeline (`src/server/media/image-processing.ts`)

Every upload - the REST route and the seed fixture importer - calls the
exact same `processUploadedCoverImage(buffer)`, in this order:

1. Exact byte-size ceiling, checked before any decoding.
2. Binary signature match (JPEG/PNG/WebP) - rejects SVG, HTML, scripts,
   PDFs, GIFs, and renamed-extension files outright.
3. Actual decode via `sharp`, bounded to the pixel ceiling above - a
   corrupted/truncated file, or one whose real decoded format disagrees
   with its signature, fails here.
4. Multi-frame rejection.
5. Auto-orientation from EXIF, proportional resize, re-encode to WebP.

Re-encoding (not passing through the original bytes) is what actually
strips EXIF/metadata and any trailing non-image payload a crafted file
might carry - `sharp`'s output never calls `.withMetadata()`, which is
what keeps metadata out by default. Verified directly:
`tests/integration/image-processing.test.ts` asserts a JPEG with
attached EXIF (`Make`/`Software` tags) produces output with no `exif`
metadata at all.

Every failure is a `ServiceError` with a client-safe message - the
underlying `sharp`/libvips error text is never forwarded to the client.

## Safe storage (`src/server/media/cover-storage.ts`)

- Storage keys are server-generated: `randomUUID() + ".webp"` - never
  derived from the original filename.
- A key must match the exact UUID+extension pattern
  (`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$`)
  before any filesystem access
  is attempted - directory traversal (`../`), absolute paths, and
  Windows-specific tricks (`..\`, drive letters) are rejected by this
  pattern match alone, before path resolution even runs. A second check
  re-verifies the resolved path is still inside the trusted root, as
  defence in depth.
- Files are written with exclusive ("wx") creation - never silently
  overwriting an existing file.
- The storage root defaults to `./uploads/course-covers` (gitignored,
  outside `src/`, never served as a static asset or imported as a
  module) and is overridable via `COURSE_COVERS_DIR` - tests always
  point this at an isolated temporary directory, never the developer's
  real uploads.

## File replacement, removal, and database consistency

Filesystem writes and the database update are not one shared
transaction - `uploadCourseCover`/`removeCourseCover`
(`src/server/services/course-cover-service.ts`) use this sequence
instead:

1. Authorise and validate (before any processing or disk write).
2. Process the image and write it under a **new** key.
3. Persist the new `coverKey`/width/height via
   `courseRepository.updateCoverIfCurrentKeyMatches` - ownership-scoped
   **and** conditioned on `coverKey` still matching the value read in
   step 1.
4. If that write affects zero rows - whether because the course was
   deleted/reassigned, or because a **concurrent replacement already
   changed its cover** - delete the just-written new file and report a
   conflict. The same cleanup also runs if the write _throws_ rather
   than returning a clean zero-row result (a dropped connection or any
   other unexpected error): either way, this request's own new file is
   never left referenced by nothing.
5. Only after the new reference is confirmed persisted is the
   **previous** file deleted (best-effort, never throws, logged on
   failure) - the old cover is never removed before the new one is
   safely in place.

Deleting a course removes its database row first, then best-effort
deletes its cover file - a cleanup failure never makes an already-
successful course deletion look like it failed.

**Concurrency policy (corrected)**: an earlier version of this service
scoped the replacement update by course id/ownership only, documented
here as an accepted "last-write-wins" tradeoff. That framing understated
the actual risk: two near-simultaneous replacements both read the same
starting `coverKey` before either writes, so an _unconditional_ update
doesn't just pick a last-write winner - it leaves the **losing**
request's own newly-written file permanently orphaned, since neither
request's own cleanup step ever targets a key it didn't itself write.
Conditioning the update on the expected current `coverKey` (step 3
above) makes the losing request's write affect zero rows instead, so it
detects the conflict and cleans up its own file immediately. Verified in
`tests/integration/course-cover-service.test.ts` ("concurrent-
replacement and failed-write cleanup"): two concurrent replacements
never leave a file on disk that the final database row - or the other
request's own result - doesn't account for, and a removal racing a
replacement it doesn't know about is rejected rather than deleting the
replacement's new file.

## Controlled image delivery and draft confidentiality

`GET /api/courses/[slug]/cover/[key]`:

- Resolves the course by slug, confirms the requested `key` matches its
  current `coverKey` exactly (not merely a wellformed key).
- Applies the exact same visibility policy as every other course read
  (`canViewCourse`): published covers are public; a draft course's
  cover is visible only to its owning instructor or an administrator.
- Every failure (wrong key, no cover, nonexistent course, unauthorised
  draft access) returns the same concealing 404 - a guessed key can
  never be used to probe for a draft's existence.
- `Content-Type: image/webp` and `X-Content-Type-Options: nosniff` on
  every response.
- **Not rendered via `next/image`** - deliberately. The built-in
  optimiser sits behind a shared, URL-keyed cache with no concept of
  this route's per-request authorisation decision; a plain `<img>`
  pointed directly at the route re-runs the real check on every
  request instead.
- **Cache policy**: every response - published or draft - is served
  `private, no-store`, never held by a shared or browser cache. An
  earlier version of this route served published covers
  `public, max-age=31536000, immutable`, reasoning that the storage key
  itself is the version (a replacement always gets a brand-new key, so
  a given key's _bytes_ never change). That reasoning conflated
  immutable bytes with immutable _access_: a course's public
  accessibility can change (unpublish) for the _same_ key without a new
  key being minted, and a long-lived public cache entry has no way to
  learn that. Corrected to `private, no-store` unconditionally, so a
  publication change always takes effect on the very next request
  regardless of any intermediate cache. Unpublishing a course still
  takes effect immediately (the next request re-runs the visibility
  check); a previously-downloaded image's bytes cannot be retroactively
  revoked from a browser that already has them, which this project does
  not claim. Covered by `tests/e2e/admin-and-covers.spec.ts` ("every
  cover response is private/no-store, and unpublishing revokes guest
  access to the same URL").

## Instructor upload interface

The cover can be added on **both** the initial creation form
(`/dashboard/courses/new`) and the course editor
(`/dashboard/courses/[slug]/edit`) - the brief's "optional cover-image
upload on create and edit" is implemented literally on both forms, not
only experienced as a continuous flow across a create-then-edit
redirect.

**Creation form** (`CourseCoverField`,
`src/components/courses/course-cover-field.tsx`): choose-and-preview
only - there is no course to attach to yet, so there is no
replace/remove action here. The chosen `File` travels inside the
surrounding form's own `FormData` straight to `createCourseAction`
(a Server Action; `next.config.ts` raises the default 1MB Server Action
body limit to accommodate a 2 MiB image). That action validates and
fully decodes the image via `processUploadedCoverImage` **before**
calling `createCourse` - a decode/signature failure returns a
cover-specific field error and creates no course at all, with every
other entered field value preserved. Only after the course row exists
does `attachProcessedCoverToNewCourse` write the already-processed
buffer to disk and persist the reference (reusing the exact write-
then-persist sequence `uploadCourseCover` uses, scoped by the new
course's own id/instructor). If that attach step itself fails (a disk
or database problem, not an image-validity problem), the course is
**not** reported as failed - it already exists - and the instructor
lands on its edit page with a clear notice to add the cover again from
there, exactly where the edit-page upload widget already lives.

**Edit form** (`CourseCoverUpload`,
`src/components/courses/course-cover-upload.tsx`): the full
choose/preview/save/replace/remove interface, for a course that may
already have content, a cover, both, or neither.

Both components share one validation module
(`src/lib/courses/cover-client-validation.ts`):

- Selecting a file shows an immediate local preview via
  `URL.createObjectURL` - never uploaded just to preview it. Object
  URLs are revoked on replacement/removal/unmount.
- A client-side format/size pre-check gives early, friendlier feedback;
  the server performs the actual, authoritative validation regardless -
  demonstrated directly in `tests/e2e/admin-and-covers.spec.ts`
  ("a file that passes the client's shallow check but fails real
  server-side decoding is rejected without creating any course"), using
  a plain-text file renamed to `.webp` to bypass the client's
  extension-based check on purpose.
  **Known, verified cross-browser quirk**: some browsers (WebKit, when
  a file is set programmatically) do not reliably populate a WebP
  file's `type` as `image/webp` - the client-side check falls back to
  the filename extension when `type` is empty, rather than falsely
  rejecting a genuinely valid WebP file. Found via the Playwright
  WebKit run for this exact feature, not assumed.
- On the edit form, "Save cover" only appears once a file is actually
  selected; "Remove cover" only appears once a cover already exists.
- A failed upload (invalid image, network error) never discards an
  already-saved valid cover, and never creates/modifies the course's
  other fields.

## Consistent display

`CourseCoverImage` (`src/components/courses/course-cover-image.tsx`) is
the one component every surface uses: homepage/catalogue cards, the
course detail page, the student "My Learning" dashboard, the instructor
"My Courses" list, and the admin courses table. A 16:9 frame
(`aspect-video`) with `object-cover` is applied uniformly regardless of
an uploaded image's real aspect ratio - uploads are never stretched,
just cropped to a consistent frame. A failed image load falls back to
the branded, category-tinted placeholder exactly once (`onError`,
guarded by component state) - never an infinite retry loop. The cover
image is treated as decorative (`alt=""`) everywhere it's shown
alongside the course title as real text, per WCAG guidance for
redundant decorative imagery.

## Sample fixtures and seed initialisation

Four original, hand-composed abstract SVG compositions (never
downloaded artwork) live under tracked `prisma/fixtures/course-covers/`

- one per category (Development/Design/Data Science/Business),
  generated by `scripts/generate-cover-fixtures.mjs` and verified to pass
  the real validation pipeline by `scripts/verify-cover-fixtures.mjs`.

`prisma/seed.ts` installs one of these four fixtures on exactly four
specific seed courses (one per category) **only at the moment each
course is first created** - the same create-if-missing gate every other
seed field already uses. A reseed never re-installs, overwrites, or
removes a cover an instructor has since replaced or removed themselves;
this is a one-time initialisation, not an ongoing default. Confirmed
idempotent: rerunning the seed script against an already-seeded
database leaves the exact same four storage keys in place and writes
no new files.

## Storage limitations

`uploads/course-covers/` is a local filesystem directory. It is **not**
persistent across an ephemeral/serverless deployment target - a real
deployment needs either a persistent volume mounted at the configured
`COURSE_COVERS_DIR`, or migrating this storage layer to an object store
(S3-compatible, etc.), which this project does not implement. This is
an explicit, documented limitation, not an oversight.

Orphan files (a cover file whose database reference was removed, but
whose on-disk deletion failed - e.g. a transient disk error during
best-effort cleanup) are not automatically swept. No maintenance script
exists for this in Day 6; an operator would need to manually compare
`coverKey` values in the database against files in the storage
directory. This is a known, accepted gap given this project's scale,
recorded here rather than silently left undocumented.
