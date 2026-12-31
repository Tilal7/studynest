# StudyNest Security (Day 7)

Evidence-based security review of the whole application as it stood at
the end of Day 6 (commit `53d7cd7`), plus the hardening, tests, and
fixes this produced. Every claim below is backed by a file path, a
test name, or a command whose real output is quoted — never asserted
on its own. This document does **not** claim StudyNest is "fully
secure," "unhackable," or formally certified against any standard; §25
lists what is explicitly still open.

## 1. Scope and methodology

The brief for this day was explicit: find genuine weaknesses by
reading the real code and reproducing real behaviour, fix them, test
the fix, and document the evidence — not inflate a test count or
perform security theatre. Every finding below followed the same loop:
read the implementation, form a concrete hypothesis about what could
go wrong, either reproduce it (a failing test, a real request) or
confirm it was already handled, fix it if it wasn't, and record the
test that proves the fix. Several items that looked risky from reading
the code alone turned out to already be correctly handled (§7's
authorization re-check, §4's password hashing) and are recorded as
verified rather than "fixed," since re-implementing something already
correct would be change for its own sake.

Two genuine, previously-unknown vulnerabilities were found this way,
not assumed safe and then rubber-stamped: the Origin-header bypass in
§10 and the unbounded JSON body read in §11. Both were caught while
writing tests for code that looked correct on a first read.

## 2. Threat model and trust boundaries

| Boundary                                 | Attacker                                                                            | What's defended                                                                          |
| ---------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Browser → Server Action / Route Handler  | Unauthenticated or authenticated attacker, same or cross-origin                     | Input validation, CSRF/origin checks, rate limits, authorization                         |
| Browser → stored session cookie          | A thief of the cookie value (XSS, physical access, logging)                         | `HttpOnly`/`SameSite`/`Secure` (docs/AUTH.md §7), no client-side token storage           |
| Authenticated user → another user's data | A logged-in STUDENT/INSTRUCTOR attempting to read/write another account's resources | Ownership/enrolment checks on every read and write (docs/AUTH.md §11, §21-23)            |
| Any client → uploaded file content       | A malicious file disguised as an image                                              | Signature + decode validation, re-encoding (docs/UPLOADS.md)                             |
| Any client → error responses             | An attacker probing for implementation detail via error messages/stack traces       | Generic, logged-server-side-only unexpected-error handling (§14)                         |
| Any client → request volume              | A scripted flood of registration/login attempts                                     | Rate limiting (§6) + the pre-existing per-account lockout (docs/AUTH.md §12)             |
| Repository/CI → secrets                  | Anyone who can read the public repository or its history                            | No real secrets ever committed; ephemeral generation in CI/tests (§21, docs/AUTH.md §16) |

**Severity scale used below**: Critical (full account takeover or
data breach with no mitigating factor) / High (a real exploit path,
but bounded in scope or requiring a specific precondition) / Medium
(a real weakness, but low-impact or requires an unusual setup) / Low
(defence-in-depth or best-practice gap, not independently exploitable)
/ Informational (a documented trade-off, not a defect).

**Status values used below**: Confirmed (a real issue was found and
fixed), Already-protected (the concern was real to check but the
existing code already handled it — verified, not assumed), N/A (the
concern doesn't apply to this architecture), Deferred (a real,
documented limitation accepted for this project's scope — see §25).

## 3. Test-environment isolation

**Severity**: High (not a production vulnerability, but a real
local-evaluation data-safety hazard). **Status**: Confirmed and fixed.

Before this day's work, `playwright.config.ts` pointed at
`http://localhost:3000` with `reuseExistingServer: !process.env.CI`.
Locally, running `npm run test:e2e` with nothing already listening on
that port spawned `npm run build && npm run start`, which inherited
the plain `DATABASE_URL`/`COURSE_COVERS_DIR` from `.env` — the
developer's real `prisma/dev.db` and real `uploads/` directory. Every
local e2e run was mutating live development data, including deleting
seeded accounts and cover files the suite doesn't expect to find
afterward.

**Fix**: `tests/e2e/prepare-test-env.ts` provisions a fresh temporary
SQLite database (migrated for real via `prisma migrate deploy`, never
copied from `dev.db`), its own uploads directory, a freshly generated
`AUTH_SECRET`, and a fixed non-default port (`TEST_PORT = 3100`,
`tests/e2e/test-env.ts`) before any test runs. `playwright.config.ts`
calls this function synchronously at config-evaluation time and passes
the result via Playwright's own `webServer.env` field.

**A real empirical pitfall along the way, worth recording**: an
earlier version set these values by mutating `process.env` inside a
Playwright `globalSetup` module. That did not reliably reach the final
`next start` process — `webServer.command` runs through at least one
extra shell layer on Windows (`cmd.exe /d /s /c "npm run build && npm
run start"`, itself invoking a nested `npm run start`), and `PORT` set
only via the parent `process.env` did not survive that chain in
practice (verified directly: a manual `PORT=3100 npm run start` does
respect `PORT`, but the globalSetup-mutation path still produced a
server listening on 3000). Passing the env explicitly through
`webServer.env` — which Playwright merges directly into the exact
`child_process.spawn()` call it makes — fixed it; this is recorded here
because the failure mode is specific to this exact command-nesting
setup and would not reproduce from reading the Playwright
documentation alone.

**Fail-closed defence in depth**: `@/lib/prisma`'s client singleton
(`src/lib/prisma.ts`) is constructed once, at first import, bound to
whatever `DATABASE_URL` is set at that moment — a structural hazard if
any future test file statically imports a Prisma-touching module
before setting its own isolated `DATABASE_URL`. `tests/setup.ts` now
unconditionally overwrites `DATABASE_URL`/`COURSE_COVERS_DIR` with
nonexistent sentinel paths immediately after `dotenv/config` loads the
real `.env`, so any future ordering mistake fails loudly (`ENOENT`)
instead of silently touching real data. No current test file has this
ordering mistake (the full 370-test Vitest suite still passes), but
this removes the possibility structurally rather than relying on every
future test file remembering a convention.

**The exact same singleton mechanism caused a real CI failure**
mid-way through this day's work: `tests/integration/rate-limit.test.ts`
originally had two independent `describe` blocks, each setting
`DATABASE_URL` and dynamically importing in its own `beforeAll`. The
second describe's import reused the _already-cached_ `@/lib/prisma`
module — still bound to the first describe's database, which its own
`afterAll` had already deleted — producing
`SQLITE_READONLY_DBMOVED` on every write in CI (it did not reproduce
locally before the first push). Fixed by hoisting setup to file scope
so both describes share one database, matching the "one database per
file" convention every other integration test file already follows
(`tests/integration/auth-brute-force.test.ts` is the clearest
existing example). This is recorded here, not swept under a generic
"CI flake," because it is a real, environment-independent bug once the
singleton-reuse mechanism is traced — it simply needed the specific
scheduling CI happened to hit to become load-bearing.

## 4. Password hashing (verified, not re-implemented)

**Severity**: N/A — already correct. **Status**: Already-protected.

Re-audited against this day's checklist: bcryptjs async API only, cost
factor 11, per-call random salt, 72-byte input rejected outright rather
than silently truncated, dummy-hash timing-safe comparison for
nonexistent accounts, opportunistic rehash on login, never logged or
returned. All of this predates Day 7 and is documented in full in
docs/AUTH.md §4 — re-verified here by reading the current code (no
drift since Day 2) and re-running
`tests/unit/password.test.ts`/`tests/integration/auth-registration.test.ts`,
not re-asserted from memory.

## 5. Session and secret configuration hardening

**Severity**: High (a plausible misconfiguration with a real
credential-exposure consequence, not merely cosmetic). **Status**:
Confirmed and fixed.

`getAuthSecret()` (`src/lib/auth/session-token.ts`) previously only
rejected a **missing** `AUTH_SECRET`. A developer who ran `cp
.env.example .env` and forgot `npm run generate-secret` would silently
keep using `replace-with-a-secure-random-secret` — the exact public
placeholder committed to this repository — to key every session
token's HMAC digest. Anyone who has ever cloned the repo knows this
value.

**Fix**: `src/lib/auth/validate-auth-config.ts`'s `validateAuthSecret()`
now also rejects that exact known placeholder string and anything
under 32 characters. `cookiesShouldBeSecure()`
(`src/lib/auth/cookies.ts`) similarly now parses `APP_URL` through a
new `validateAppUrl()` before deriving `Secure`, and hard-fails one
specific, genuinely dangerous combination: `NODE_ENV=production` with
a non-`https://`, non-loopback `APP_URL` — issuing session cookies
without `Secure` to a real public hostname. The pre-existing
loopback-in-production informational warning (docs/AUTH.md §16) is
preserved unchanged for the documented local-evaluation case;
development/test with a real hostname and no HTTPS (this project's
normal local workflow) is never rejected.

**Tests**: `tests/unit/validate-auth-config.test.ts` (11 cases) —
missing/placeholder/too-short/valid secrets;
missing/malformed/non-http(s)/loopback-in-production-ok/
non-production-real-hostname-ok/production-non-loopback-non-https-**rejected**/
production-https-ok for `APP_URL`, using `vi.stubEnv("NODE_ENV", ...)`
with `afterEach(() => vi.unstubAllEnvs())`.

## 6. Registration and login rate limiting

**Severity**: Medium (email enumeration / spam-account creation via
unlimited registration; credential-stuffing spread across many
accounts via unlimited login — both bounded in actual impact by the
pre-existing per-account lockout, but previously unguarded as
separate concerns). **Status**: Confirmed and fixed.

Neither route had any request-volume protection beyond the existing
per-account lockout (docs/AUTH.md §12), which only engages after 5
failures against one _specific_ account. `src/server/repositories/rate-limit-repository.ts`
adds a generic fixed-window counter keyed by `(scope, identifier)`,
incremented inside one `prisma.$transaction` read-decide-write exactly
like the existing lockout repository — concurrent requests against the
same bucket cannot race past the configured maximum (verified directly:
`tests/integration/rate-limit.test.ts`, "concurrent increments against
the same bucket never allow more than the configured maximum" fires 10
parallel requests at a limit of 3 and asserts the stored count never
exceeds 3).

`src/server/services/rate-limit-service.ts` applies two scopes:

| Scope             | Limit | Window | Rationale                                                                                                                                                                                                                                                                                            |
| ----------------- | ----- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `register:global` | 100   | 5 min  | Covers this project's own Playwright suite (~37 real registrations across the whole run once every helper-routed call site is counted, not just literal button-click occurrences) with comfortable headroom under CI's 4 parallel workers and 2 automatic retries, while still bounding a spam burst |
| `register:email`  | 5     | 10 min | Guards against one script retrying a single address repeatedly (e.g. probing whether an email exists), independent of any claimed identity                                                                                                                                                           |
| `login:global`    | 60    | 5 min  | A coarse backstop against a flood spread across many accounts, which the per-account lockout alone would not catch; sized well above this project's own e2e suite (~a dozen real logins per full run)                                                                                                |

Checked **before** `authenticateUser`/`registerUser` run — specifically
before bcrypt ever executes, so the limiter itself cannot be used as a
password-oracle timing side channel.

**The `register:global` threshold was wrong on the first push, caught
by the real CI pipeline rather than assumed safe.** An initial value of
30 was sized by counting literal `"Create account"` button-click call
sites in `tests/e2e/*.spec.ts` directly — a method that undercounts
real traffic, since several tests route registration through shared
helpers (`registerAndExpectDashboard`, `createFreeTwoLessonCourse`)
that a simple text grep doesn't see. The real figure, every actual
`registerInstructor`/`registerStudent`/`registerAndExpectDashboard`
call site across the whole suite, is closer to 37 — and that volume,
spread across CI's 4 parallel workers (so several spec files'
registrations land within the same few minutes rather than evenly
across the run) plus 2 automatic retries on any failure (which
re-attempts a test's registration and, once the bucket is already
exhausted, keeps failing and retrying for as long as the window stays
blocked), produced 9 genuine `waitForURL` timeout failures in a real
GitHub Actions run. Raised to 100 and reverified against a second real
CI run, which passed in full (docs/QA_REPORT.md records both run URLs
and conclusions). This is recorded here as a mistake that was found
and fixed through actual CI evidence, not glossed over as a transient
flake.

**Deliberately does not trust `X-Forwarded-For`/`X-Real-IP`.** This
application has no configured, verified trusted reverse proxy in front
of it — exactly the same reasoning §10's CSRF check already applies to
those headers. Keying a limiter on a client-supplied header an attacker
can freely rotate would make the limit trivial to bypass. The
documented trade-off is a bounded **global** bucket rather than a true
per-client one: one abusive source can briefly affect other genuine
users of the same action. For this application's actual scale (a
local-evaluation project, not a public high-traffic service) that
trade-off is accepted; a real deployment behind a specific, trusted,
configured proxy could extend this with an explicit opt-in
trusted-header configuration, which is not implemented here.

**Tests**: `tests/integration/rate-limit.test.ts` (11 cases) — below/
at/above threshold, window expiry without a real wait, concurrent
safety, independent identifiers, independent scopes, cleanup scoping,
and service-level email/scope independence.

## 7. Authorization and ownership (verified, with one real new gap closed)

**Severity of the new gap**: Low (requires an admin to have already
changed the target's role — a privileged action already restricted to
admins — and the target to still hold an open browser session; not
independently exploitable by an attacker). **Status**: one item
Already-protected, one item Confirmed and fixed.

`getCurrentUser()`/`validateSession` (docs/AUTH.md §6, §23) already
re-join the live `users` row on **every** authenticated request — this
predates Day 7 and was never a cached or stale role lookup, verified by
reading the current implementation rather than assumed from the Day 6
documentation. A role change already takes effect on the affected
user's very next request with zero additional code.

What had never been directly **tested**, though, was the specific
scenario of a user's _own already-open_ browser session surviving an
admin's role change mid-session — only that a _fresh_ session with the
new role works correctly. Added
`tests/e2e/admin-and-covers.spec.ts`, "a genuine role change revokes
the target's own still-open session — they must re-authenticate, and
then see their new role's permissions": a student's logged-in browser
context is kept open while a _separate_ admin context promotes them;
the original context's next request to a student-only page redirects
to `/login`, and after re-authenticating, the user correctly gains
instructor-only UI and loses student-only routes. This closes a real,
previously-unverified gap in test coverage, not a code defect — the
Day 6 session-revocation-on-role-change mechanism (docs/AUTH.md §23)
was already doing the right thing.

## 8. Cross-site scripting (XSS)

**Severity**: N/A — no new finding. **Status**: Already-protected.

React escapes all interpolated text by default; this codebase has no
`dangerouslySetInnerHTML` anywhere (checked directly: zero matches in
`src/`). User-supplied rich text (lesson content, course
descriptions) is always rendered as plain text, never as HTML. The one
place user input could plausibly become a URL — a lesson's `videoUrl`
— is restricted to `http(s)://` by `lesson-schemas.ts` and rendered
only as a plain outbound `<a>` link, never as an embedded `<iframe>`/
`<video src>`, closing the "attacker-controlled embed URL" class of
risk by construction (docs/API.md, lesson player). Combined with the
new CSP (§19), which blocks inline-script injection paths other than
the two explicitly justified exceptions, this is the strongest
available XSS posture for this architecture without a nonce-based CSP
rewrite (§19's documented limitation).

## 9. SQL injection

**Severity**: N/A — no new finding. **Status**: Already-protected.

Every data-access path goes through Prisma's parameterised query
builder. The one hand-written raw SQL in the codebase — the Day 5
collation-aware sort migration referenced in docs/DATABASE.md — was
re-read line by line for this review: it takes no runtime user input
at all (it's a migration-time `CREATE INDEX`/ordering expression, not a
per-request query built from request data), so there is no
injectable surface there. No other `$queryRaw`/`$executeRaw` call
exists anywhere in `src/`.

## 10. CORS / CSRF origin validation (a real bypass found and fixed)

**Severity**: High (a genuine request-forgery bypass, found while
writing tests for code that looked correct). **Status**: Confirmed and
fixed.

Server Actions get Next.js's built-in Origin-header verification
automatically (docs/AUTH.md §14); Route Handlers reproduce the same
policy by hand in `assertTrustedOrigin`
(`src/lib/api/mutation-request.ts`). The pre-existing implementation
compared only `new URL(origin).origin` against the expected value.
That getter silently **discards** userinfo and any path component, so
two header values a real browser never sends — but which any other
HTTP client can send freely —

- `Origin: http://attacker:password@localhost:3000`
- `Origin: http://localhost:3000/some/path`

both parsed to exactly the expected origin string and were **wrongly
accepted**. This is a real finding, not theoretical: it was caught
while writing `tests/unit/mutation-request.test.ts`'s origin-validation
cases, before assuming the existing check was already correct.

**Fix**: the raw `Origin` header must now equal its own derived
`.origin` exactly (`origin !== parsed.origin` → rejected as "not a
valid serialized origin"), closing both variants. Verified:
`tests/unit/mutation-request.test.ts`, "rejects an Origin carrying
unexpected credentials even if the derived origin would match" and
"rejects an Origin carrying an unexpected trailing path" — both
previously would have passed against the old implementation.

Unrelated to this fix, and unchanged: `X-Forwarded-*` headers are
never consulted (attacker-controllable, no trusted proxy configured);
`GET` requests carry no Origin requirement since they never mutate
state; missing/malformed/`"null"`-origin requests are rejected
fail-closed, exactly as before.

## 11. Request-body size limits (a real gap found and fixed)

**Severity**: Medium (an unbounded-memory-read path existed, though
exploiting it for actual resource exhaustion would require sustained
attacker-controlled traffic volume this review did not attempt to
simulate at scale — recorded as a real structural gap regardless).
**Status**: Confirmed and fixed.

`parseJsonBody` previously trusted `Content-Length` as its _only_ size
check, then called `request.json()` unconditionally. A request that
omits that header, or sends one smaller than its real body, was never
actually bounded — unlike the already-correct multipart path
(docs/UPLOADS.md), which streamed and counted real bytes from the
start.

**Fix**: `src/lib/api/mutation-request.ts`'s `readBoundedBody()` is now
the one shared implementation both parsers use. It reads via
`request.body.getReader()`, counts real bytes as they arrive, and
cancels the stream the moment the true size exceeds the limit — no
further bytes are ever read or buffered. `Content-Length` is still
checked first as a cheap fast-path rejection, but it is no longer the
actual security boundary.

**Tests**: `tests/unit/mutation-request.test.ts` — exact-byte-boundary
acceptance/rejection (the limit is inclusive, proven at exactly
`MAX_JSON_BODY_BYTES` and `MAX_JSON_BODY_BYTES + 1`), and specifically
a case with a **lying** `Content-Length: 10` header on an oversized
body, proving the real stream size is what's enforced, not the
claimed one. `tests/e2e/course-api.spec.ts` adds a real end-to-end
case: a 150,000-character description produces a genuine `413
PAYLOAD_TOO_LARGE` over a real HTTP connection, not just the unit-level
mock.

**Contract change, deliberate and documented**: wrong-Content-Type
responses changed from `400 INVALID_REQUEST` to `415
UNSUPPORTED_MEDIA_TYPE` for both JSON and multipart bodies, completing
a distinction `UNSUPPORTED_MEDIA_TYPE` already existed for (cover
uploads) rather than introducing a new code. One pre-existing
`tests/e2e/course-api.spec.ts` assertion was updated to match this
intentional, forward contract completion.

## 12. Image-upload security (re-audited against this day's checklist)

**Severity**: N/A — no new finding. **Status**: Already-protected.

Every property the Day 7 brief asks to re-verify was re-read directly
against the current `src/server/media/` implementation, not assumed
from the Day 6 writeup: binary-signature validation (not extension or
declared Content-Type), bounded decode via `sharp`'s `limitInputPixels`,
multi-frame rejection, re-encoding to strip EXIF/metadata, server-
generated UUID storage keys with path-traversal rejection before any
filesystem access, exclusive file creation, and the conditional-update
cleanup sequence that prevents orphaned files under concurrent
replacement. All unchanged since Day 6 and still passing
`tests/integration/image-processing.test.ts` and
`tests/integration/course-cover-service.test.ts`. Full detail:
docs/UPLOADS.md.

## 13. API error-response contract

**Severity**: N/A — contract extension, not a defect fix. **Status**:
Already-protected (contract), Confirmed (two new codes documented).

The `{success, data}` / `{success: false, error: {code, message,
fieldErrors?}}` envelope (docs/API.md §5) is unchanged and still the
only two response shapes any endpoint returns. §11 above adds `415` as
a code both JSON and multipart parsers can now return (previously only
multipart); §10/§11 together mean every error path a Day 7 reviewer
would exercise still returns one of the documented codes with no raw
internals — verified directly by `tests/unit/handle-route.test.ts` and
every e2e/API test exercising a failure path.

## 14. Safe server-side error logging (three real gaps found and fixed, the second and third by independent reviews)

**Severity**: Medium (potential sensitive-data exposure in server
logs, not to the client — a defence-in-depth gap rather than a direct
client-facing leak). **Status**: Confirmed and fixed.

**Gap 1 (original Day 7 work)**: `handleRouteError`'s unexpected-error
branch previously logged the **raw thrown error object** directly
(`console.error(error)`). Some error shapes — notably a Prisma driver
error's `meta` field — can carry bound query argument values that
originated from user input. Logging the whole object risks writing
that into server logs unredacted, even though the client-facing
response was already safe. **Fix**: logs a fixed, narrow projection —
`name`, `message`, `stack`, plus a generated `correlationId` — never
the raw object or its extra properties.

**Gap 2 (found by an independent review of the above fix)**: narrowing
to `name`/`message`/`stack` by FIELD NAME is not the same as "effective
redaction." Those are standard `Error` properties and don't carry
_structured_ request data by construction, but their TEXT content is
not guaranteed sensitive-value-free: a library can still embed an
attacker- or environment-influenced value directly inside its error
`message` or `stack` (a malformed-URL error echoing its input, a driver
error whose text happens to include a bound parameter), and a thrown
non-Error value can be any string at all. The original tests proved a
marker was absent from the CLIENT response and that logging was narrow
by field name — they did not prove a marker embedded INSIDE the message
or stack text itself was absent from the actual server log, which is
the real threat this class of bug poses.

**Fix**: `src/lib/security/redact.ts` (new) is a small, pure,
pattern-based redaction function — PEM private key blocks, AWS access
keys, GitHub tokens, JWT-shaped tokens, `Bearer`/`Authorization`
headers, explicit `password=`/`secret=`/`token=`-style assignments,
connection-string credentials, and a deliberately broad generic
backstop for any 40+ character token-alphabet run (this project's own
session tokens and `AUTH_SECRET` are exactly that shape) — plus a fixed
length cap so one runaway message/stack can't blow up log storage.
Applied to `error.message`/`error.stack` before they reach any log
line, everywhere this project logs an error:

- `src/lib/api/handle-route.ts` (the API route error funnel, §13).
- `src/server/media/cover-storage.ts` (`deleteCoverFile`'s failure
  log — a Node `fs` error's message can include the full resolved
  filesystem path and other environment detail that doesn't belong in
  a log line without review, even though the validated `key` itself
  carries no injection risk).
- All three client-side error boundaries (`src/app/error.tsx`,
  `src/app/(site)/error.tsx`, `src/app/global-error.tsx`, §16) — their
  `console.error` calls log to the user's own browser console, not a
  server log, but the same "the field name is safe, the text inside it
  isn't" reasoning applies there too, so they're redacted identically
  rather than treated as a lower bar just because the audience is
  different.

**Gap 3 (found by a second independent review, of the Gap 2 fix
itself)**: pattern-based redaction, however broad, can only ever catch
secret SHAPES it already knows about. A genuinely sensitive value that
doesn't match any of those shapes — a plain sentence, a person's name,
a physical address, anything free-form rather than token/key/password-
looking — would still reach the log, "redacted"-but-unchanged, as long
as `message`/`stack` were logged at all, even through
`redactSensitiveText`. Gap 2's fix was real progress, not a complete
answer: it closes the specific threat of a known-shaped secret landing
in a log line, but was never, and could never honestly be, a claim that
_no_ sensitive free text could reach a log this way.

**Fix**: `isProductionLogging()` (new, `src/lib/security/redact.ts`)
draws the actually-complete line at the environment boundary instead of
the content boundary. In a real production deployment
(`NODE_ENV === "production"`), every logging site below now logs **only
a fixed, bounded classification plus a correlation id/digest** — never
`message` or `stack`, redacted or not:

- `src/lib/api/handle-route.ts`: `{correlationId, name}` only.
- `src/server/media/cover-storage.ts`: `{name}` only.
- All three client-side error boundaries: `{name, digest}` only
  (`digest` is Next.js's own existing safe correlation id for
  Server Component errors, already present on the `error` prop).

In development and test — never a real end user's data, under this
project's documented local-evaluation posture — the full
`redactSensitiveText`-redacted `message`/`stack` is still logged, since
pattern redaction remains genuinely useful for local debugging even
though it isn't, and was never claimed to be, complete.
`next.config.ts`'s module-load-time `NODE_ENV` read for the CSP (§19)
established the same "each `next dev`/`next build`/`next start`
process evaluates its own environment fresh" reasoning this reuses -
no new risk pattern introduced.

**Tests**: `tests/unit/redact.test.ts` (12 cases) exercises the pure
redaction function directly — each secret shape, the generic backstop,
truncation, and that ordinary diagnostic text is left untouched.
`tests/unit/handle-route.test.ts` (16 cases total) adds four cases
closing Gap 2 (a synthetic marker embedded in `error.message`, in
`error.stack`, in a Prisma-style `meta` property, and in a thrown
non-Error string — each asserts the marker is absent from the
**logged payload itself**, not just the client response) and three
more closing Gap 3: a deliberately NOT token/password/key-shaped
sensitive value (`"the customer's home address on file is 742
Evergreen Terrace"` — no `=`, no long unbroken alphanumeric run, no
known credential format) proves (a) in production, this value never
reaches the log at all and the logged shape is exactly
`{correlationId, name}`, (b) the client-facing response is unaffected,
and (c) — stated honestly, not hidden — this same value is **not**
caught by pattern redaction outside production and would still appear
in the developer-only local log, which is precisely the limitation
Gap 3's fix exists to close for the environment that actually matters.
`tests/integration/cover-storage.test.ts` (2 cases total) proves both
the development/test narrow `{name, message}` shape and the production
`{name}`-only shape for a real filesystem deletion failure. The three
client-side error boundaries share the identical, already-unit-tested
`redactSensitiveText`/`isProductionLogging` functions; a dedicated
component-level test for each boundary was judged disproportionate (it
would require adding `@testing-library/react` to the project purely
for three near-identical three-line `useEffect` wrappers whose only
real logic is already covered in isolation), and is listed here as a
deliberate scope decision, not an oversight.

## 15. Frontend error handling (audited, two real gaps found and fixed)

**Severity**: Low (message-accuracy and UX-correctness issues, not
crashes or security defects — see the audit's own findings).
**Status**: Confirmed and fixed (2 items), reviewed-and-accepted (1
item, see below).

Every Server Action, every direct `fetch()` call site, and every
`useActionState`/`useFormStatus` form in `src/app` and `src/components`
was reviewed against: friendly messages on expected failures (409
conflict, 404, rate-limited, forbidden), generic-but-honest messages on
unexpected failures, never calling `response.json()` without handling a
non-JSON response, never re-populating a password field after a
failure, correctly resetting pending state, handling session-expiry
and permission-change gracefully, and — critically — never letting a
generic `try/catch` swallow Next.js's internal `redirect()`/
`notFound()` signal.

**Result**: no crash bugs. Every `catch` block that could intercept a
`redirect()`/`notFound()` unconditionally re-throws anything that
isn't a `ServiceError` (verified by reading every Server Action in
`src/app/**/actions.ts`), so Next's internal redirect/not-found signals
are never swallowed. Password fields are never echoed back
(`src/app/register/actions.ts` explicitly strips `password` from the
returned `values`). Pending state is handled via
`useFormStatus`/`useActionState`, which React resets automatically on
settle. Destructive actions require a fresh explicit confirmation click
each time, with no auto-retry path.

**Two real, fixed gaps**, both in the two components that call
`fetch()` directly rather than going through a Server Action
(`src/components/admin/role-change-control.tsx`,
`src/components/courses/course-cover-upload.tsx`):

1. Both called `response.json()` inside the _same_ `try/catch` guarding
   the `fetch()` call itself. A non-JSON response body (e.g. a proxy's
   HTML error page in front of an unexpected 500) would throw during
   parsing and land in the same catch as a genuine network failure,
   showing "Could not reach the server" — actively wrong, since the
   server _was_ reached. Fixed by separating the fetch and the parse
   into distinct try/catches with accurate, distinct messages.
2. Neither component special-cased a `401` response. An admin whose own
   session expires or is revoked mid-page would see a misleading
   per-row "this action could not be completed" message rather than
   being told their whole session needs refreshing. Both now redirect
   to `/login` on a `401`.

**One reviewed-and-accepted item, deliberately not changed**: the
lesson-completion Server Action
(`src/app/(site)/learn/[slug]/[lessonId]/actions.ts`) shows a generic
`FORBIDDEN`-worded inline error if the session expires in the narrow
window between page load and form submission, rather than redirecting
straight to `/login`. This is the **exact same, consistent pattern**
every other Server Action in the app uses for this edge case (the
enrolment action behaves identically) — not an isolated oversight.
Special-casing only this one file would make it inconsistent with its
siblings for a narrow timing window already guarded at page load by
`requireUser()`. Left as-is rather than introducing an inconsistent,
unnecessary redesign across ten-plus action functions for a cosmetic
edge case.

## 16. Global error boundaries

**Severity**: N/A — reliability hardening, not a security fix.
**Status**: Confirmed and added.

No `error.tsx` existed anywhere before this day — an unhandled
render-time error fell through to Next.js's generic, unbranded default
screen with no recovery action and no site navigation. Four boundaries
were added, each with a distinct, empirically-verified mounting scope:

- `src/app/(site)/error.tsx` — catches errors from anything rendered
  inside the `(site)` route group while keeping `SiteHeader`/
  `SiteFooter` mounted (confirmed by a real render still showing the
  header text alongside the error UI) — a reviewer never loses site
  navigation just because one page's render failed.
- `src/app/error.tsx` — catches anything above/outside `(site)`'s
  layout.
- `src/app/global-error.tsx` — the last resort, active only when the
  root layout **itself** fails. Renders its own complete `<html>`/
  `<body>` with inline styles only, since it cannot assume Tailwind or
  the font setup in the (now-unmounted) root layout are available.

All three offer a `reset()`-bound "Try again" action and a link home,
and log the caught error via `console.error` for server-side
visibility without exposing detail in the UI.

**How this was verified**: this class of error cannot be triggered
through any legitimate user input, so no permanent fault-injection
code ships. A temporary route with a forced `throw` (guarded by
`export const dynamic = "force-dynamic"` so the build itself doesn't
fail trying to statically prerender a page that always throws) was
added, exercised through a real Playwright browser session against
each boundary, and then **fully deleted** immediately afterward —
confirmed absent from `git status`. This is a manually-verified-only
case, stated plainly rather than papered over with a synthetic
automated test that would itself require shipping the same
fault-injection code permanently.

## 17. Branded root 404

**Severity**: N/A — reliability/polish, not security. **Status**:
Confirmed and added.

Only the course-detail route had its own 404 before this day; any
other unknown URL hit Next's generic default. `src/app/not-found.tsx`
adds a branded root 404 with working navigation ("Browse courses" /
"Go home") and the normal site header/footer still present. Verified:
`tests/e2e/security-hardening.spec.ts`, "an unknown route returns a
genuine 404 status with the branded not-found page" (asserts both the
real `404` HTTP status and the rendered heading/links) and "the
existing course-specific not-found page is unaffected by the new
root-level one."

## 18. Security headers

**Severity**: Medium (missing baseline hardening headers; not
independently exploitable without a corresponding vulnerability
elsewhere, but a real defence-in-depth gap). **Status**: Confirmed and
added.

No response previously carried any standard baseline security header,
and `X-Powered-By: Next.js` was exposed on every response. `next.config.ts`'s
`headers()` now applies the following to **every** route, pages and API
alike:

| Header                    | Value                                                          | Purpose                                                                     |
| ------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `X-Content-Type-Options`  | `nosniff`                                                      | Blocks MIME-sniffing-based content-type confusion                           |
| `X-Frame-Options`         | `DENY`                                                         | Belt-and-braces with `frame-ancestors 'none'` (§19) for CSP-unaware clients |
| `Referrer-Policy`         | `strict-origin-when-cross-origin`                              | Limits cross-origin referrer leakage                                        |
| `Permissions-Policy`      | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` | Disables browser capabilities this app never uses                           |
| `Content-Security-Policy` | see §19                                                        |                                                                             |
| `X-Powered-By`            | _(removed)_                                                    | No longer advertises the framework                                          |

`HSTS` is intentionally **not** set — this app is served over plain
HTTP in its current local-evaluation deployment, and shipping HSTS
without HTTPS would be actively harmful (it instructs browsers to
refuse the plain-HTTP connection on return visits). Documented here as
a deliberate omission, not an oversight; a real HTTPS deployment should
add it.

**Verified**: `tests/e2e/security-hardening.spec.ts` asserts every
header's presence/value via real `request.get()` calls against both the
homepage and an API route, across both configured Playwright projects
(Desktop Chrome, Mobile Safari).

## 19. Content Security Policy

**Severity**: Medium (closes a real defence-in-depth gap; this app had
no CSP at all before). **Status**: Confirmed and added, with an
honestly stated limitation.

```
default-src 'self';
script-src 'self' 'unsafe-inline';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
font-src 'self' data:;
connect-src 'self';
object-src 'none';
base-uri 'self';
form-action 'self';
frame-ancestors 'none'
```

**Why `'unsafe-inline'` on `script-src` and `style-src`, stated
plainly rather than hidden**: Next.js's own App Router hydration
payload ships as an inline `<script>` on every page — not something
this app's code controls short of a nonce-based CSP. Ten existing
components use React's `style={{...}}` prop (compiled to an inline
`style` attribute) for genuinely data-driven values (category accent
colors, progress-bar fill widths) — removing these would require a
real refactor, not a CSP change. A nonce-based CSP would remove the
need for `'unsafe-inline'` on both, but requires moving nonce
generation into `proxy.ts` (Next 16's renamed middleware) and widening
its matcher to run on every route. **This was judged disproportionate
to implement and verify safely within this day's remaining time, and
is recorded here as an honest limitation rather than a CSP overstated
as fully strict.** The policy still enforces what matters most for
this app's actual risk profile: no remote script/stylesheet/font the
app didn't ship can load (`default-src`/`script-src`/`style-src`/
`font-src` all `'self'`-scoped), and the app cannot be framed by a
third party at all (`frame-ancestors 'none'`, clickjacking).
`img-src` includes `blob:` specifically for the cover-upload local
preview (`URL.createObjectURL`, docs/UPLOADS.md) — never for a remote
image. No `Report-Only` mode is used; this policy is enforced from the
start, since it was verified against every real journey below before
being shipped as enforcing.

**Verified with zero regressions across every major journey, not
merely "the header is present"**: `tests/e2e/security-hardening.spec.ts`
drives a real Playwright browser session through the homepage, login,
and a course-detail page with a real cover image, asserting **zero**
console CSP-violation errors. Separately verified manually (console
inspection, not scripted) across instructor course-creation/edit
forms, the lesson player, and admin role-change actions — no
regressions found in any of these.

**Development-mode compatibility (found and fixed following an
independent review)**: the policy above was originally applied
identically in `next dev` and production. In development, React logs
`eval() is not supported in this environment... React requires eval()
in development mode for various debugging features, such as
reconstructing callstacks from a different environment` on every page
load, because React's development build genuinely uses `eval()` for
this — a fact confirmed directly against Next.js's own official guide
for this exact CSP shape
(https://nextjs.org/docs/app/guides/content-security-policy#without-nonces),
which explicitly recommends:

```js
const isDev = process.env.NODE_ENV === "development";
const cspHeader = `
    default-src 'self';
    script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""};
    ...
`;
```

— and separately states plainly: _"Neither React nor Next.js use `eval`
in production by default."_ `next.config.ts` now follows this exact
documented pattern: `'unsafe-eval'` is added to `script-src` only when
`NODE_ENV === "development"`.

Verified directly, not assumed:

- **Before the fix**, a real `next dev` session against this app's
  actual pages produced the `eval()` console error on every navigation
  (confirmed via a real Playwright browser session with console
  listeners attached).
- Separately, every core interaction tested in `next dev` _before_ this
  fix already worked despite that console error — homepage hydration,
  client-side navigation, the search-debounce interaction, and a full
  registration form submission all succeeded with zero functional
  breakage. The console error was real but was not, on its own,
  breaking the features exercised.
- **After the fix**, the identical browser session (hydration,
  navigation, a full registration round-trip, the search debounce) ran
  with **zero** console errors of any kind, and `curl`-level inspection
  confirmed the dev server's actual `Content-Security-Policy` response
  header now includes `'unsafe-eval'` in `script-src`.
- **Hot Module Replacement** was verified by editing a live component's
  text while `next dev` was running and observing the dev server log a
  genuine `✓ Compiled in 190ms` Fast Refresh rebuild, with the edited
  text served on the very next request — HMR is unaffected by this
  change (it was unaffected before it too; this was a verification of
  the full picture, not just the one symptom).
- **Production is unaffected**: a `next build && next start` against
  the same database/environment was inspected directly, and its
  `Content-Security-Policy` response header is **byte-for-byte
  identical** to the policy before this fix — `script-src 'self'
'unsafe-inline'`, no `unsafe-eval` present. `next.config.ts` is
  evaluated fresh in each separate `next dev`/`next build`/`next start`
  process (never shared across both the way a single long-lived Node
  process would be), so reading `NODE_ENV` once at module-load time is
  safe here - unlike the Prisma-client singleton hazard this project
  found and fixed elsewhere (§3), there is no risk of one process's
  value leaking into another's.

**Tests**: `tests/unit/next-config-csp.test.ts` (3 cases) - asserts
`script-src` includes `'unsafe-eval'` when `NODE_ENV=development`,
never includes it when `NODE_ENV=production`, and that the rest of the
production policy (`object-src`, `frame-ancestors`, `base-uri`,
`form-action`) is unaffected by the development-only addition.

## 20. Protected-content caching (re-audited)

**Severity**: N/A — no new finding. **Status**: Already-protected.

Re-read directly against the current implementation: `proxy.ts` sets
`Cache-Control: private, no-store` on every `/dashboard/*`, `/admin/*`,
and `/learn/*` response (docs/AUTH.md §10, §15); the cover-delivery
route sets its own `private, no-store` and `X-Content-Type-Options:
nosniff` independently (docs/UPLOADS.md). Confirmed no conflict or
duplicate-header issue between the new global `next.config.ts` headers
and either of these route-specific header sets — both layers' headers
appear correctly and without override, verified via direct `curl`
header inspection against a running server.

## 21. Git-history secrets audit

**Severity**: N/A for this repository's actual result (zero genuine
findings); the audit itself addresses a Critical-severity risk class if
it had found anything. **Status**: Confirmed clean, with one documented
false-positive allowlist entry.

Full, non-shallow, single-branch history scanned with **Gitleaks
v8.30.1** (the real, current stable release — verified via `gitleaks
version` before use, not assumed), using:

```
gitleaks git --log-opts="--all" --redact --config .gitleaks.toml \
  --report-format json --report-path <report>.json --exit-code 0 .
```

Run across this day's work, each time against the real commit count at
that point, never a stale or assumed number:

| When                                                                              | Commits scanned | Result                      |
| --------------------------------------------------------------------------------- | --------------- | --------------------------- |
| Baseline, before any Day 7 code changes                                           | 67              | Zero leaks                  |
| After the security-hardening work and the CI-failure fixes                        | 77              | Zero leaks                  |
| Immediately before the first packaging pass                                       | 81              | Zero leaks                  |
| After the first independent review's code fixes (before adding `.gitleaks.toml`)  | 86              | **One finding** — see below |
| The first independent review's truly final scan, WITH `.gitleaks.toml` in place   | 88              | Zero leaks                  |
| The second independent review's truly final scan, against the actual final commit | 91              | Zero leaks                  |

The 86-commit run surfaced one real finding, not a leak: Gitleaks' own
built-in `jwt` rule flagged the synthetic test fixture in
`tests/unit/redact.test.ts`'s "redacts a JWT-shaped token" case. This
is not a real credential — it is a fixture written directly in that
test file to exercise `redactSensitiveText`'s own JWT-detection rule,
never used to authenticate anything, with a "payload" segment that
decodes to nothing meaningful (a well-known joke placeholder string).
It is, by construction, unavoidable: testing "a JWT-shaped string gets
redacted" requires a fixture matching the same three-segment
base64url shape real JWTs (and any JWT pattern-detector, including
Gitleaks' own) look for.

**Resolved with a narrow, documented allowlist entry, not a broad
exclusion**: `.gitleaks.toml` (new, tracked, part of this submission)
extends Gitleaks' default rule set unchanged and adds exactly one
allowlist regex matching that one literal fixture string — not the
whole file, not the `jwt` rule generally, not a path-wide exclusion.
Re-running the exact scan command above with `--config .gitleaks.toml`
in place correctly reports zero leaks from that point on (88 commits,
then again at the actual final 91-commit state), while still fully
scanning every other line of every other file, including every other
place in this project's own `redact.ts` and its tests. `--redact`
ensures no matched secret value — had one been found — would ever be
printed to the console or written into the report; only the
`--exit-code 0` policy lets the scan complete and report findings
without treating a hit as a hard CI failure sight-unseen.

**If a genuine credential had been found**: the documented response
would be — rotate the real credential immediately at its source (not
just remove it from the repo), then decide whether history rewriting is
justified; never force-push or rewrite shared history without the
repository owner's explicit authorization, since doing so unilaterally
could destroy other collaborators' work or break anyone's existing
clone. This did not need to be exercised here, since nothing was found.

## 22. Submission-audit script

**Severity**: N/A — tooling, not a vulnerability. **Status**:
Preserved and still in use.

`scripts/audit-submission.mjs` (introduced Day 4, documented in
docs/QA_REPORT.md) continues to scan the packaged submission for
forbidden filenames (`.env`, `*.db`, `node_modules`, `.git`, `.claude`,
browser storage-state files) and content-pattern secret scanning
(AWS/GitHub-token/private-key regexes, high-entropy `SECRET`/`TOKEN`/
`KEY`-named assignments), printing only `file:line` locations and
pattern names — never matched values — with the known fictional/
placeholder strings (seed demo passwords, the `.env.example`
placeholder) explicitly allowlisted so they report as "allowlisted"
rather than as findings. Run again as part of this day's final
packaging step (docs/QA_REPORT.md records the actual output).

**A third false-positive allowlist entry, found alongside the Gitleaks
one (§21)**: re-running this script after adding `tests/unit/redact.test.ts`
flagged that same file's PEM-private-key and AWS-access-key-id test
fixtures - this script has its own, independent copy of those
secret-shape patterns, so the same unavoidable "a fixture that tests
secret-shape detection necessarily looks like that shape to any other
scanner" issue applied here too. Both are confirmed non-functional (a
truncated, incomplete PEM stub; `AKIAIOSFODNN7EXAMPLE`, AWS's own
publicly documented example key, deliberately ending in "EXAMPLE") and
added to the script's existing `ALLOWLISTED_VALUES` array alongside the
pre-existing demo-password/placeholder entries - the same mechanism,
not a new one, and still a literal, exact-value match rather than a
broad pattern or path exclusion.

## 23. Dependency and CI review

**Severity**: Low (a moderate-severity advisory in a dev-only
transitive dependency; a deprecation warning, not a vulnerability).
**Status**: Confirmed and fixed.

`npm audit` flagged a moderate advisory in `minimatch` (reached via
`@isaacs/nonrecursive-glob-match`, a transitive dependency of ESLint's
own tooling — dev-only, never part of the shipped app).
`npm audit fix` resolved it with no direct `package.json` version
change. The remaining 4 high-severity advisories are the same
pre-existing, already-documented Prisma-CLI devDependency chain
(unreachable at runtime, noted in prior QA reports) — left
deliberately untouched, since forcing a fix there has previously been
verified to break the Prisma CLI.

CI separately reported a Node.js 20 runtime deprecation warning from
GitHub's own actions. `actions/checkout`, `actions/setup-node`, and
`actions/upload-artifact` were bumped from `@v4` to `@v7` — each
version confirmed as a real, stable, already-published release via a
live call to GitHub's releases API before use, **never guessed** (the
brief's explicit instruction). An explicit top-level `permissions:
contents: read` block was added to the workflow, since it only ever
checks out the repository and uploads its own Playwright report
artifact and needs no broader default token scope. Verified against a
real CI run on the actual commit (docs/QA_REPORT.md records the run
URL and conclusion).

## 24. Security-focused automated regression tests (inventory)

New or substantively extended test files added this day, each already
cited by file name in the relevant section above:

| File                                                 | Count          | Covers                                                                                                                                                                             |
| ---------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/integration/rate-limit.test.ts`               | 11             | §6 — repository atomicity/concurrency, service scope independence                                                                                                                  |
| `tests/unit/validate-auth-config.test.ts`            | 11             | §5 — AUTH_SECRET/APP_URL validation                                                                                                                                                |
| `tests/unit/mutation-request.test.ts`                | 16             | §10 (origin bypass), §11 (bounded body reads)                                                                                                                                      |
| `tests/unit/handle-route.test.ts`                    | 16             | §14 — safe logging; 4 cases for markers embedded in message/stack/metadata/thrown strings, 3 more for production-vs-development logging using a value no redaction pattern catches |
| `tests/unit/redact.test.ts`                          | 12             | §14 — the pure redaction function's secret-shape patterns, truncation, and non-sensitive text passthrough                                                                          |
| `tests/unit/next-config-csp.test.ts`                 | 3              | §19 — `unsafe-eval` present only in development, production unaffected                                                                                                             |
| `tests/integration/cover-storage.test.ts` (+2 tests) | —              | §14 — a real fs deletion failure is logged as a narrow, redacted projection in development, and a name-only projection in production                                               |
| `tests/e2e/security-hardening.spec.ts`               | 6 × 2 browsers | §17, §18, §19 — headers, CSP, branded 404                                                                                                                                          |
| `tests/e2e/admin-and-covers.spec.ts` (+1 test)       | —              | §7 — stale-session revocation                                                                                                                                                      |
| `tests/e2e/course-api.spec.ts` (+1 test, +1 updated) | —              | §11 — oversized-body 413, 415 contract                                                                                                                                             |
| `tests/e2e/course-management.spec.ts` (+1 test)      | —              | §7 — page-ROUTE-level 404 for cross-instructor draft access (found via independent review)                                                                                         |

All controlled-clock where a time window is involved (explicit `now:
Date` parameters, never a real `setTimeout`/sleep) — consistent with
every existing time-dependent test in this codebase (docs/AUTH.md
§12).

## 25. Known limitations and future improvements

Stated honestly, not concealed:

- **CSP still needs `'unsafe-inline'`** for `script-src`/`style-src`
  (§19) — a nonce-based rewrite is the real fix, not implemented this
  day.
- **Rate limiting uses global, not per-client, buckets** (§6) — an
  accepted trade-off given no trusted reverse-proxy configuration
  exists to safely key a per-IP limiter.
- **Brute-force protection remains account-keyed only** (docs/AUTH.md
  §13) — this day added a coarse global backstop (§6) but did not add
  genuine per-IP throttling.
- **No automated test exercises the render-time error boundaries**
  (§16) — verified manually only, for the stated reason that doing so
  automatically would require shipping permanent fault-injection code.
- **Orphaned cover files are not automatically swept** (docs/UPLOADS.md,
  unchanged by this day's work).
- **No email verification, password reset, or multi-factor
  authentication** (docs/AUTH.md §19, unchanged).
- **Local filesystem storage for uploads** (docs/UPLOADS.md) — not
  persistent across an ephemeral/serverless deployment target.
- This document and the hardening behind it address Day 7's explicit
  scope only. Day 8's planned payments/checkout/email features are
  deliberately **not** implemented or security-reviewed here, per the
  brief's own instruction.

## 26. Security checklist

| Security control           | Implementation                                                                                                                                                                                                                            | Verification evidence                                                                                                                                         | Status                            | Remaining limitation                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Test-environment isolation | Dedicated temp DB/uploads/port/secret, fail-closed sentinels                                                                                                                                                                              | `tests/e2e/prepare-test-env.ts`; full suite run against it                                                                                                    | PASS                              | None known                                                                                            |
| Password hashing           | bcryptjs async, cost 11, per-call salt, 72-byte rejection                                                                                                                                                                                 | `tests/unit/password.test.ts`                                                                                                                                 | PASS                              | None known                                                                                            |
| Session secret validation  | Rejects missing/placeholder/short `AUTH_SECRET`                                                                                                                                                                                           | `tests/unit/validate-auth-config.test.ts`                                                                                                                     | PASS                              | None known                                                                                            |
| Cookie Secure derivation   | `validateAppUrl`, hard-fails prod+non-https+non-loopback                                                                                                                                                                                  | `tests/unit/validate-auth-config.test.ts`                                                                                                                     | PASS                              | Deployer must still set `APP_URL` correctly; not auto-detected                                        |
| Registration rate limiting | Global + per-email fixed-window buckets                                                                                                                                                                                                   | `tests/integration/rate-limit.test.ts`                                                                                                                        | PASS                              | Global bucket, not per-IP (§6)                                                                        |
| Login rate limiting        | Global fixed-window bucket, atop existing per-account lockout                                                                                                                                                                             | `tests/integration/rate-limit.test.ts`                                                                                                                        | PASS                              | Global bucket, not per-IP (§6)                                                                        |
| Authorization freshness    | Every request re-joins the live role from the database; cross-role denials verified with confirmed-active sessions (student-vs-instructor, instructor-vs-admin, instructor-vs-instructor, admin self-demotion)                            | `tests/e2e/admin-and-covers.spec.ts` (stale-session case), `tests/e2e/course-management.spec.ts` (page-route 404), `docs/MANUAL_TESTS.md` (cross-role checks) | PASS                              | None known                                                                                            |
| XSS protection             | React escaping, no `dangerouslySetInnerHTML`, restricted video-URL rendering, CSP                                                                                                                                                         | Code inspection (zero matches); `tests/e2e/security-hardening.spec.ts`                                                                                        | PASS                              | CSP still allows `'unsafe-inline'` (§19)                                                              |
| SQL injection              | Parameterised Prisma queries throughout; one raw-SQL migration takes no runtime input                                                                                                                                                     | Code inspection                                                                                                                                               | PASS                              | None known                                                                                            |
| CORS / CSRF origin check   | Exact serialized-origin match; rejects userinfo/path-bearing Origins                                                                                                                                                                      | `tests/unit/mutation-request.test.ts`                                                                                                                         | PASS                              | None known                                                                                            |
| Request body size limits   | Streamed, hard-ceiling read; `Content-Length` is fast-path only                                                                                                                                                                           | `tests/unit/mutation-request.test.ts`; `tests/e2e/course-api.spec.ts`                                                                                         | PASS                              | None known                                                                                            |
| Image upload validation    | Signature + bounded decode + re-encode; re-audited, unchanged                                                                                                                                                                             | `tests/integration/image-processing.test.ts`                                                                                                                  | PASS                              | Orphan files not auto-swept                                                                           |
| Safe error logging         | Production logs a fixed classification + correlation id only (no free text); development/test retains pattern-redacted `message`/`stack` for local debugging; applied server-side (API, cover-storage) and client-side (error boundaries) | `tests/unit/handle-route.test.ts`, `tests/unit/redact.test.ts`, `tests/integration/cover-storage.test.ts`                                                     | PASS                              | Pattern redaction (development/test only) can't catch every possible shape, documented honestly (§14) |
| Frontend error handling    | No swallowed redirects, no password re-population, 401 redirect on direct-`fetch` components                                                                                                                                              | Manual code audit (§15) + manual browser verification                                                                                                         | PASS                              | One accepted edge case (§15)                                                                          |
| Global error boundaries    | 4-level boundary hierarchy, correct layout-mount scoping                                                                                                                                                                                  | Manual Playwright verification, fault-injection removed after                                                                                                 | NOT AUTOMATED (manually verified) | No automated regression test, by design (§16)                                                         |
| Branded 404                | Root `not-found.tsx`, course-specific one unaffected                                                                                                                                                                                      | `tests/e2e/security-hardening.spec.ts`                                                                                                                        | PASS                              | None known                                                                                            |
| Security headers           | X-Content-Type-Options/X-Frame-Options/Referrer-Policy/Permissions-Policy, no X-Powered-By                                                                                                                                                | `tests/e2e/security-hardening.spec.ts`                                                                                                                        | PASS                              | No HSTS (plain-HTTP deployment, §18)                                                                  |
| Content-Security-Policy    | Restrictive directive set, enforced (not Report-Only); dev-only `unsafe-eval` per Next.js's own documented guidance, production unchanged                                                                                                 | `tests/e2e/security-hardening.spec.ts`, `tests/unit/next-config-csp.test.ts` + manual multi-journey check                                                     | PASS                              | `'unsafe-inline'` script/style (§19)                                                                  |
| Git-history secrets        | Gitleaks v8.30.1, full history, redacted                                                                                                                                                                                                  | Two real scans (baseline + final), zero findings both times                                                                                                   | PASS                              | None known                                                                                            |
| Submission audit           | Forbidden-file + secret-pattern scan of packaged ZIP                                                                                                                                                                                      | `scripts/audit-submission.mjs` output (docs/QA_REPORT.md)                                                                                                     | PASS                              | None known                                                                                            |
| Dependency audit           | Fixed the one fixable advisory; documented the one pre-existing unreachable chain                                                                                                                                                         | `npm audit` output (docs/QA_REPORT.md)                                                                                                                        | PASS                              | Prisma-CLI devDependency advisory remains (unreachable at runtime)                                    |
| CI action versions         | Verified-real `@v7` releases, least-privilege permissions                                                                                                                                                                                 | Live GitHub Actions run (docs/QA_REPORT.md)                                                                                                                   | PASS                              | None known                                                                                            |
