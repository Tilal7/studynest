# StudyNest Authentication (Day 2)

## 1. Authentication architecture

Database-backed opaque sessions, not JWTs. A session is a random,
high-entropy token the client holds in an `HttpOnly` cookie; the server
stores only a keyed digest of it and looks up the matching row on every
request. The architecture is layered so each concern has exactly one
place it lives:

| Layer                    | File(s)                                                                                       | Responsibility                               |
| ------------------------ | --------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Validation               | `src/lib/auth/schemas.ts`                                                                     | Zod schemas for registration/login input     |
| Password hashing         | `src/lib/auth/password.ts`                                                                    | bcrypt hash/verify, dummy-hash timing safety |
| Session tokens           | `src/lib/auth/session-token.ts`                                                               | Generate/hash opaque tokens                  |
| Cookies                  | `src/lib/auth/cookies.ts`                                                                     | Cookie name, attributes, get/set/clear       |
| User repository          | `src/server/repositories/user-repository.ts`                                                  | Raw Prisma access to `User`                  |
| Session repository       | `src/server/repositories/session-repository.ts`                                               | Raw Prisma access to `Session`               |
| Login-attempt repository | `src/server/repositories/login-attempt-repository.ts`                                         | Atomic lockout state machine                 |
| Session service          | `src/server/services/session-service.ts`                                                      | create/validate/invalidate session           |
| Login-attempt service    | `src/server/services/login-attempt-service.ts`                                                | Lockout check/record, message formatting     |
| Auth service             | `src/server/services/auth-service.ts`                                                         | Orchestrates register/login end to end       |
| Authorization            | `src/server/auth/current-user.ts`                                                             | `getCurrentUser`/`requireUser`/`requireRole` |
| Mutations                | `src/app/register/actions.ts`, `src/app/login/actions.ts`, `src/server/auth/logout-action.ts` | Server Actions                               |

Components and pages never import a repository or Prisma directly —
only a service. `requireUser`/`requireRole` are the single place a
page asks "who is this and are they allowed here," and every protected
page calls one of them itself (see §9).

## 2. Authentication and session flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Server Action
    participant S as auth-service
    participant D as Database

    B->>A: Submit /register or /login form
    A->>A: Zod-validate + normalise email
    alt Login
        A->>S: authenticateUser(email, password)
        S->>D: checkLockout(identifier)
        D-->>S: locked / not locked
        S->>D: findByEmailWithPasswordHash
        S->>S: bcrypt.compare (or dummy hash)
        alt invalid credentials
            S->>D: recordFailure (atomic transaction)
            S-->>A: INVALID or LOCKED
        else valid credentials
            S->>D: confirmNotLockedAndReset (one atomic transaction)
            S->>D: createSession (new random token)
            S-->>A: token + safe user
        end
    else Register
        A->>S: registerUser(input)
        S->>D: create User (unique email enforced by DB)
        S->>D: createSession
    end
    A->>B: Set-Cookie (HttpOnly, SameSite=Lax) + redirect to role dashboard

    B->>A: Request /dashboard/* (cookie attached)
    A->>S: getCurrentUser() -> validateSession(token)
    S->>D: lookup by tokenHash, check expiresAt
    D-->>S: session + safe user, or nothing
    S-->>A: user or null
    alt no user
        A->>B: redirect to /login
    else role mismatch
        A->>B: redirect to /unauthorized
    else authorised
        A->>B: render protected page
    end
```

## 3. Registration flow

`POST` via the `registerAction` Server Action (`src/app/register/actions.ts`):

1. Read `name`, `email`, `password`, `confirmPassword`, `role` from
   `FormData`.
2. Validate with `registerSchema` (`src/lib/auth/schemas.ts`): name
   required and length-bounded; email trimmed, lower-cased, format- and
   length-checked; password ≥8 chars, ≤200 chars, and rejected outright
   (not truncated) if its UTF-8 encoding exceeds 72 bytes; password
   confirmation must match; `role` accepts only `"STUDENT"` or
   `"INSTRUCTOR"` — `"ADMIN"` and any other value fail validation.
3. On success, `registerUser` hashes the password and inserts the row.
   If the email is already taken, Postgres/SQLite's unique constraint
   raises `P2002`, which maps to a field error on `email`: "This email
   is already registered."
4. On success, a session is created immediately and the browser is
   redirected straight to the new user's dashboard — the one,
   consistent post-registration flow this project uses (the assignment
   allows either that or redirect-to-login; this one needs no second
   round trip).

### Role assignment

Public registration can only ever produce a `STUDENT` or `INSTRUCTOR`
account. This isn't a runtime `if (role === "ADMIN") reject()` check —
`registerSchema`'s Zod enum only accepts those two literal strings, so
`RegisterInput["role"]` is a TypeScript union of exactly those two
values. Nothing downstream, including `registerUser`, has a code path
that could pass `"ADMIN"` through, by construction. A forged `role`
field in the raw POST body is rejected at the schema boundary before
it ever reaches application code.

### Account enumeration trade-off

Registration's "this email is already registered" error necessarily
reveals that an account exists — the assignment requires this exact,
clear message. This is a deliberate, narrow exception to the
enumeration-resistant posture **login** takes (§5): a duplicate-email
check only ever confirms something about an email the requester
already typed themselves, which is a materially smaller disclosure
than a login oracle that lets an attacker probe arbitrary emails.

## 4. Password hashing

- **Library**: `bcryptjs` (already a Day 1 dependency), always via its
  **async** `hash`/`compare` API — never `hashSync`/`compareSync` on
  any request path. bcryptjs is pure JavaScript with no native
  binding, so a cost-11 hash takes real, CPU-bound wall-clock time;
  calling the sync variant from a Server Action would block the
  Node.js event loop for that entire duration, stalling every other
  concurrent request the single server process is handling.
- **Work factor**: 11, benchmarked on the development machine
  (bcryptjs, not native bcrypt):

  | Cost            | Avg. hash time |
  | --------------- | -------------- |
  | 10              | ~271 ms        |
  | **11 (chosen)** | **~470 ms**    |
  | 12              | ~1027 ms       |

  11 clears the assignment's "at least 10" floor with one step of
  headroom, without pushing interactive login/registration latency
  much past half a second on this hardware. This number was chosen for
  interactive-latency reasons, not to make the test suite faster — the
  test suite pays the same cost-11 price on every real call (see
  `docs/QA_REPORT.md` for actual measured test run times).

- **Per-password salt**: bcrypt generates an independent salt per call;
  two users with the same password get different hashes (verified in
  `tests/unit/password.test.ts` and `tests/integration/auth-registration.test.ts`).
- **72-byte limit**: bcrypt only uses the first 72 bytes of input and
  silently ignores the rest — so a password that collides with another
  in its first 72 bytes would (silently) hash identically. Rather than
  accept that silently, `registerSchema` rejects any password whose
  UTF-8 encoding exceeds 72 bytes outright, with a clear validation
  error.
- **Dummy-hash comparison**: logging in with an email that has no
  matching account still runs a full `bcrypt.compare` against a
  pre-computed constant hash, so the response takes the same shape of
  time as a real wrong-password attempt — see §5.
- **Opportunistic upgrade**: on a successful login, if the stored
  hash's cost factor is below the current target (11), it's
  transparently rehashed and the stored hash is updated. This doesn't
  apply to the Day 1 seed accounts specifically (they're already
  rehashed at cost 11 as of the Day 2 seed update), but it means any
  future work-factor bump upgrades real users' hashes automatically on
  their next login, with zero migration needed.
- **Never logged, never returned**: no server code logs a submitted
  password or includes `passwordHash` in any response. Repository
  functions other than `findByEmailWithPasswordHash` never select it
  at all (`src/server/repositories/user-repository.ts`) — it can't leak
  from a function that never loaded it from the database.

## 5. Login flow

`POST` via `loginAction` (`src/app/login/actions.ts`) →
`authenticateUser` (`src/server/services/auth-service.ts`):

1. Validate input with `loginSchema` (email normalised; password only
   length-bounded, not policy-checked — a pre-Day-2-policy-change
   password must still be able to log in).
2. Check the login-attempt lockout for the normalised email **before**
   touching the password at all. If locked, return the lockout message
   immediately — no credential check happens.
3. Look up the user by email, **including** the password hash.
4. `verifyPassword(password, user?.passwordHash)` — if `user` is
   `undefined`, this compares against the dummy hash instead of
   returning `false` immediately, so a nonexistent-account attempt
   takes the same ~470ms as a real one.
5. If invalid (wrong password, or no such user): record a failed
   attempt against the normalised email and return
   `"Invalid email or password"` — identical wording and response
   shape regardless of which case it was.
6. If valid: run the **atomic final decision** — recheck the lockout
   status and, only if still clear, reset the failure counter, in one
   transaction (see §12 — this closes a real race condition) —
   opportunistically rehash if needed, create a new session, and
   redirect to the user's dashboard.

No part of the login response — status code, body shape, timing, or
wording — differs between "no such account" and "wrong password."

## 6. Session-token generation and storage

- `generateSessionToken()`: `crypto.randomBytes(32)` (256 bits),
  base64url-encoded. This is the value the browser holds.
- `hashSessionToken(token)`: `HMAC-SHA256(AUTH_SECRET, token)`, stored
  as `Session.tokenHash` (unique). **The raw token is never written to
  the database.**
- **Why HMAC and not plain SHA-256**: a 256-bit CSPRNG token can't be
  brute-forced either way, so the keyed digest isn't meaningfully
  stronger against that threat than an unkeyed hash would be. The real
  reason is that it gives `AUTH_SECRET` a genuine, load-bearing purpose
  in this architecture (and means rotating `AUTH_SECRET` invalidates
  every existing session, which is a reasonable thing to want during a
  real secret-rotation event). This is stated plainly rather than
  oversold as a cryptographic strength claim it doesn't need to make.
- **Lookup**: `sessionRepository.findByTokenHash` selects only
  `id`, `expiresAt`, and the user's `id`/`name`/`email`/`role` — never
  `passwordHash`, via an explicit Prisma `select`.

## 7. Cookie attributes

| Attribute  | Value                   | Reasoning                                                                                                   |
| ---------- | ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| `HttpOnly` | always                  | Inaccessible to JavaScript — defeats token theft via XSS                                                    |
| `SameSite` | `Lax`                   | Blocks the cookie on cross-site POSTs/subresource requests while still allowing normal top-level navigation |
| `Secure`   | conditional — see below |                                                                                                             |
| `Path`     | `/`                     | Host-wide; no narrower scope is needed                                                                      |
| `Max-Age`  | 7 days (604,800s)       | See §8                                                                                                      |

**`Secure` is derived from `APP_URL`, not `NODE_ENV`.** `npm run start`
sets `NODE_ENV=production` but still serves plain HTTP on `localhost` —
tying `Secure` to `NODE_ENV` would silently break cookie delivery for
anyone evaluating the production build locally, since browsers drop
`Secure` cookies sent over plain HTTP. `Secure` is instead `true` only
when `APP_URL` starts with `https://`, which is a value only the
deployer sets, not something read from an attacker-influenceable
request header (an `X-Forwarded-Proto` header is not trusted here,
since this project doesn't configure a reverse proxy to strip and
re-set it). **Trade-off**: if StudyNest is ever deployed behind a
TLS-terminating reverse proxy, `APP_URL` must be updated to an
`https://` URL for secure cookies to turn on automatically — this is a
manual deployment step, not something the app detects for you.

## 8. Session expiration and revocation

- **Duration**: 7 days, fixed from creation (`SESSION_DURATION_MS` in
  `src/lib/auth/cookies.ts`) — not a sliding/rolling expiration. A user
  active right up to the boundary is logged out at exactly 7 days
  regardless of recent activity. Trade-off: simpler to reason about and
  test than a sliding window, at the cost of occasionally logging out
  someone who was actively using the app. Documented here as a known,
  deliberate choice rather than an oversight.
- **Validation**: `validateSession` rejects a token if no session row
  matches its digest, or if `expiresAt <= now` — and in the latter
  case, deletes that row as a side effect.
- **Cleanup**: `createSession` also calls
  `sessionRepository.deleteExpired()`, an indexed, best-effort sweep
  that only ever removes rows where `expiresAt <= now` — it cannot
  delete an active session. There's no separate scheduled job; cleanup
  piggybacks on the login path, which is sufficient at this scale.
- **Revocation**: logging out deletes the specific session row
  (`invalidateSession`). There's no "log out everywhere" feature yet —
  a future addition would delete all `Session` rows for a `userId`.

## 9. Logout behaviour

`logoutAction` (`src/server/auth/logout-action.ts`) is a Server Action
invoked from a `<form action={logoutAction}>` in the header — a POST
under the hood, not a GET link. It:

1. Reads the session token from the cookie.
2. Deletes the matching `Session` row (`invalidateSession`) — the
   server now has no record of that token at all.
3. Clears the cookie (`clearSessionCookie`, same name/path/attributes
   so the browser actually removes it).
4. Redirects to `/`.

Replaying the old cookie value after this (manually re-injecting it,
or via a saved HTTP request) fails `validateSession` immediately,
because step 2 already removed the only row that token could match —
verified directly in
`tests/integration/auth-login-session.test.ts` ("logout invalidates
the session server-side...") and end-to-end in
`tests/e2e/auth.spec.ts` ("replaying an old session is impossible
after logout").

## 10. Protected-route policy

Every protected page calls `requireUser()` or `requireRole()`
**directly**, in the page component itself — not only in a shared
layout, and not only in `proxy.ts`. This was an explicit instruction in
the assignment, and it's also just more robust: a shared layout can be
bypassed by a route that doesn't use it (now or after a future
refactor), but a check inside the page itself cannot be skipped by
anything upstream of it.

`proxy.ts` (Next.js 16's renamed `middleware.ts` convention — it now
runs on the Node.js runtime, not Edge, but this project still doesn't
give it a database-backed authorization job) does exactly two
non-authoritative things for `/dashboard/*`, `/admin/*`, and (Day 4)
`/learn/*`:

1. Sets `Cache-Control: private, no-store` on the response (§13).
2. Redirects a request with **no session cookie at all** straight to
   `/login`, purely to save a render — it does not validate the
   cookie's contents.

A request with a _present but invalid/expired/forged_ cookie sails
past the proxy and is caught by the page's own `requireUser()` call,
which is the only place that actually touches the database.

## 11. Role-permission matrix

| Route                 | Anonymous  | Student                               | Instructor                   | Admin                       |
| --------------------- | ---------- | ------------------------------------- | ---------------------------- | --------------------------- |
| `/` (homepage)        | ✅         | ✅                                    | ✅                           | ✅                          |
| `/login`, `/register` | ✅         | redirected to own dashboard           | redirected to own dashboard  | redirected to own dashboard |
| `/dashboard`          | → `/login` | → `/dashboard/learning`               | → `/dashboard/courses`       | → `/admin`                  |
| `/dashboard/learning` | → `/login` | ✅                                    | → `/unauthorized`            | → `/unauthorized`           |
| `/dashboard/courses`  | → `/login` | → `/unauthorized`                     | ✅                           | → `/unauthorized`           |
| `/admin`              | → `/login` | → `/unauthorized`                     | → `/unauthorized`            | ✅                          |
| `/learn/[slug]/[id]`  | → `/login` | ✅ only if enrolled, course published | ✅ own courses, preview only | ✅ any course, preview only |

Every `/dashboard`/`/admin` cell above is covered by a Playwright test
(`tests/e2e/auth.spec.ts`, "Role and route protection") driving a real
direct URL entry — not inferred from reading the code. The `/learn/*`
row's entitlement logic is covered in
`tests/integration/lesson-entitlement.test.ts` and
`tests/e2e/learning.spec.ts`.

Data-layer ownership is enforced one level deeper than routing:
`getEnrollmentsForStudent(studentId)` and
`getCoursesForInstructor(instructorId)` require the id as a parameter
sourced only from the verified session, never from a client-suppliable
value, and only ever return rows matching that id
(`tests/integration/auth-ownership.test.ts`). This means a future page
that forgot its own `requireRole()` check still couldn't leak another
user's enrolments or courses — and it's the seam Day 3's course
ownership rules (who can edit/publish a given course) will extend.

## 12. Brute-force protection

**Policy**: fixed-window lockout, keyed by normalised email
(`src/server/repositories/login-attempt-repository.ts`):

- A failed attempt increments `failedAttempts` for that identifier.
- On reaching 5, `lockedUntil` is set to `now + 15 minutes`; further
  attempts — even with the correct password — are rejected with
  "Too many failed sign-in attempts. Please try again in N minutes."
  until `lockedUntil` passes.
- Once the lock expires, the **next** attempt starts a fresh count at
  1 (not a sliding window that forgives old failures one at a time).
- A **successful** login deletes the `LoginAttempt` row entirely,
  resetting the count to zero immediately.
- The identifier is the same `normalizeEmail()` output used by
  registration and login, so `" Test@Example.com "`,
  `"TEST@EXAMPLE.COM"`, and `"test@example.com"` all share one lockout
  state — capitalisation or whitespace can't be used to dodge the
  limit.
- **Applies identically to nonexistent accounts.** The lockout check
  runs before the user lookup, keyed purely on the submitted email
  string — an attacker probing random emails gets locked out of each
  one after 5 attempts exactly like a real account would, so lockout
  behaviour itself never reveals whether an account exists.

**Concurrency**: `recordFailure` wraps its read-decide-write sequence
in a short Prisma transaction (`$transaction`) — it does not do any
password hashing inside the transaction, keeping it fast. The SQLite
connection also has an explicit busy-timeout set (`src/lib/prisma.ts`)
so competing transactions queue instead of erroring under load. Tested
directly with 8 concurrent failing requests against the same
identifier (`tests/integration/auth-brute-force.test.ts`,
"concurrent failing attempts cannot together exceed the 5-attempt
threshold inconsistently") — the account locks exactly once, not
zero or multiple times.

**A failed attempt against an already-locked account never extends the
lock.** `recordFailure` checks whether the account is already locked
_before_ deciding whether to increment the count, and if so, returns
the existing `lockedUntil` unchanged — it does not recompute a new
`now + 15 minutes` window. This matters specifically under
concurrency: several requests can all read "not locked yet" before any
of them writes, then each call `recordFailure` with its own,
real-wall-clock `now`. Without this check, the first to commit locks
the account, and every later one — seeing a lock that hasn't expired
yet — would recompute `lockedUntil` from _its own, later_ `now`,
pushing the expiry out again and again for as long as failed attempts
keep arriving. Verified with controlled, deliberately _different_
timestamps rather than one shared `now`
(`tests/integration/auth-brute-force.test.ts`, "a failed attempt
against an already-locked account does not extend the lockout window
(controlled, differing timestamps)") — the account unlocks at exactly
the original 15-minute mark regardless of how many further failures
arrived while it was locked.

**The race this project specifically closes**: a correct-password
login request can be in flight at the exact moment a _different_,
concurrent request pushes the same account's failure count to 5. The
final decision — "is this still clear to log in, and if so, reset the
failure count" — is made by `confirmNotLockedAndReset`, one atomic
transaction, not a separate check followed by a separate reset. That
distinction is the fix, not just a refactor: a plain `checkLockout()`
call followed later by a separate `resetAttempts()` call leaves a gap
between them — a concurrent failure that locks the account in that gap
would have its brand-new lock silently deleted by the reset, letting
the correct-password request through anyway. Combining both steps into
one transaction closes that gap. Covered by
`tests/integration/auth-brute-force.test.ts`, "rechecks lockout
immediately before issuing a session" (an `authenticateUser`-level
race via `Promise.all`) and "the final-decision check never resets a
lock that formed between the initial check and this point" (a
deterministic reproduction that drives the repository functions
directly in the exact problematic order, rather than depending on
`Promise.all` scheduling luck to land that way).

**Testing the 15-minute expiry**: every lockout function takes an
explicit, optional `now: Date` parameter (default `new Date()`).
Tests pass fixed or advanced `Date` objects to exercise "still locked
at 14 minutes" and "unlocked after 15 minutes and 1 second" without
an actual 15-minute wait.

## 13. Lockout limitations

- **Denial-of-service by lockout is possible**: anyone who knows (or
  guesses) a victim's email can lock that account for 15 minutes
  repeatedly, indefinitely, just by submitting 5 wrong passwords. This
  is a known, documented trade-off of email-keyed lockout without any
  IP-based component. A production system would add per-IP throttling
  alongside the per-account one, so a single source can't cheaply deny
  service to many accounts at once.
- **No progressive delay**: each of the 5 attempts before lockout is
  processed at the same (already real, ~470ms bcrypt) speed — there's
  no increasing backoff between attempts 1–4.
- **No distributed/shared-cache throttling**: the lockout state lives
  in the same SQLite database as everything else, which is correct and
  sufficient for a single-server deployment but would need a shared
  store (Redis, or the eventual production Postgres database) behind
  multiple app instances.
- **Future improvements**: IP-based rate limiting as a second signal,
  progressive delays, and alerting on repeated lockouts as a signal of
  targeted credential-stuffing activity.

## 14. CSRF considerations

All three authentication mutations (register, login, logout) are
implemented as Next.js **Server Actions**, invoked from real
`<form action={...}>` elements. Server Actions carry Next.js's built-in
Origin-header verification (checking the request's `Origin` against its
`Host`) on every invocation since Next.js 13.4 — a cross-site page
cannot successfully trigger one. Combined with the session cookie's
`SameSite=Lax` attribute (which already prevents the cookie being sent
on most cross-site POST requests in the first place), this is
considered adequate CSRF protection for same-origin Server Actions and
is the idiomatic approach for this framework, rather than hand-rolled
CSRF tokens that would duplicate protection the framework already
provides.

**Boundary condition, stated explicitly**: this protection is specific
to Server Actions. If any future auth-adjacent mutation is implemented
as a traditional Route Handler (`route.ts`) instead, it would **not**
automatically inherit this Origin check and would need its own CSRF
handling. Nothing in this project currently does that for an
authentication mutation.

## 15. Browser Back and caching behaviour

Two independent layers, because neither alone is fully reliable across
browsers (an HTTP `Cache-Control` header alone does not guarantee a
page is excluded from the back-forward cache in every browser):

1. **`Cache-Control: private, no-store`** on every `/dashboard/*` and
   `/admin/*` response, set in `proxy.ts`.
2. **`ProtectedContentGuard`** (`src/components/auth/protected-content-guard.tsx`),
   wrapped around every dashboard's content: listens for the
   `pageshow` event, and if `event.persisted === true` (the page was
   restored from the bfcache rather than freshly requested), forces
   `window.location.reload()`. That reload is a genuine new request,
   which re-runs the page's `requireUser()`/`requireRole()` check
   against the _current_ session — if it was invalidated (e.g. by
   logout) since the page was cached, the reload redirects to
   `/login` instead of showing the stale cached HTML.

**Closing the gap between "restored" and "reloaded"**: a bfcache
restore makes the page visible to the user the instant `pageshow`
fires, but `reload()` still takes a real round trip — so relying on
the reload alone leaves a window where the stale snapshot is on screen
before the fresh response replaces it. `ProtectedContentGuard` also
listens for `pagehide`, which fires _right before_ the page is
snapshotted into the bfcache, and synchronously sets
`document.documentElement.style.visibility = "hidden"` when
`event.persisted` is true. That hidden state becomes part of the
cached snapshot itself — so the next time it's restored, it is already
invisible before any script has had a chance to run, closing the
window rather than racing to win it.

**Verified behaviour** (`tests/e2e/auth.spec.ts`, Desktop Chrome and
Mobile Safari): log in, navigate to a dashboard, log out, press
Back → redirected to `/login`, dashboard heading not visible.
Separately, manually re-injecting a cookie with the pre-logout session
value and requesting the dashboard directly also redirects to
`/login`, confirming the protection holds even without relying on
browser back/forward navigation specifically.

**Limitation, stated plainly**: the _redirect-after-reload_ half of
this is verified end-to-end with a real browser back-navigation above.
The _hide-before-cache_ half is straightforward to reason about (it's
a synchronous assignment in the same handler the browser already
guarantees runs before snapshotting), but asserting it with a
sub-frame timing test turned out not to be reliable across engines —
an earlier attempt to dispatch synthetic `pagehide`/`pageshow` events
directly passed on Desktop Chrome but did not reproduce the same
listener invocation on WebKit/Mobile Safari, which is a test-harness
limitation of simulating that specific event pair outside a real
navigation, not a difference in the shipped behaviour. This is
recorded here rather than papered over with a flaky or synthetic test.

## 16. Environment configuration

See `.env.example` for the authoritative list. Summary:

| Variable       | Required for  | Notes                                                                                                                                                                                                     |
| -------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL` | Day 1 + Day 2 | SQLite file path                                                                                                                                                                                          |
| `APP_URL`      | Day 1 + Day 2 | Also now determines the `Secure` cookie flag (§7)                                                                                                                                                         |
| `AUTH_SECRET`  | Day 2         | Keys the session-token HMAC digest (§6). **Not** used for anything else — there is no JWT-signing or cookie-encryption use of this value in this architecture, so don't assume it does more than it does. |

The value committed in `.env.example` is a **public placeholder** —
anyone who has cloned this repository has seen it, so it must never
actually be used. Run `npm run generate-secret`
(`scripts/generate-auth-secret.mjs`) after copying `.env.example` to
`.env` to overwrite it with a freshly generated value, or generate one
by hand:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

**Day 4 update:** CI no longer uses any hardcoded `AUTH_SECRET`
literal. A dedicated step (`.github/workflows/ci.yml`, "Generate
ephemeral AUTH_SECRET") generates a fresh random value with
`node -e "crypto.randomBytes(32)..."` on every run, masks it in the
log immediately with `::add-mask::`, and exports it only through
`$GITHUB_ENV` — the value is never echoed, written to a file, or
visible in any step's output. `tests/setup.ts`'s local fallback (used
when running `npm test` outside CI with no `.env`) generates its own
fresh random value the same way, replacing a previous hardcoded
test-only literal — see `docs/QA_REPORT.md` "Security audit" for the
reasoning (processes sharing a test database/session still need a
_consistent_ value within one run, which inheriting through
`env: { ...process.env }` across spawned subprocesses already
provides, without that value ever being a literal in the repo).

**`Secure` cookie misconfiguration is surfaced, not silent**:
`cookiesShouldBeSecure()` (`src/lib/auth/cookies.ts`) logs a one-time
server-side warning if `NODE_ENV=production` but `APP_URL` does not
start with `https://` — the exact situation where session cookies
would be issued without `Secure` in what looks like a real deployment.
This is a warning, not a hard failure, because `npm run start` over
plain HTTP for local evaluation is this project's explicitly supported
configuration and legitimately hits the same condition — the warning
exists so an actual production deployment that forgot to update
`APP_URL` notices it in its logs, rather than running indefinitely
with insecure cookies unnoticed.

## 17. Fictional test-account credentials

**For local evaluation only — never real credentials, never reused
anywhere else.** All seeded via `npm run db:seed`
(`prisma/seed.ts`).

| Role          | Email                           | Password             |
| ------------- | ------------------------------- | -------------------- |
| Student       | `olivia.bennett@example.com`    | `StudyNest123!`      |
| Student       | `daniel.okafor@example.com`     | `StudyNest123!`      |
| Student       | (4 more — see `prisma/seed.ts`) | `StudyNest123!`      |
| Instructor    | `hannah.whitfield@example.com`  | `StudyNest123!`      |
| Instructor    | `marcus.ferreira@example.com`   | `StudyNest123!`      |
| Administrator | `admin@studynest.example`       | `StudyNestAdmin123!` |

All seed accounts share the same `StudyNest123!` demo password
_except_ the administrator, which uses a separate, equally-fictional
demo password (`StudyNestAdmin123!`) so it's never confused with a
student/instructor credential in a screen-recording or screenshot.
These are stored only as bcrypt hashes — the plaintext values above
exist nowhere in the database or codebase, only in this documentation,
exactly as the assignment requires for reviewer testing.

**Restricted to intentional local evaluation**: `prisma/seed.ts`
refuses to run at all when `NODE_ENV=production`, unless
`ALLOW_PRODUCTION_SEED=true` is explicitly set
(`prisma/seed.ts`, checked before anything else executes). This is a
direct guard against the scenario where these fictional,
publicly-documented passwords — including the administrator's — end
up in a real, non-evaluation database because a deploy script happened
to run `npm run db:seed` against it. It does not run during CI's
"Seed database" step (which executes before `npm run build`, so
`NODE_ENV` is not yet `production` at that point) or during local
`npm run dev` evaluation, so normal use is unaffected.

## 18. Testing each role

```bash
npm run db:migrate:deploy && npm run db:seed && npm run dev
```

- **Student**: sign in as `olivia.bennett@example.com` →
  `/dashboard/learning` shows her real enrolments and progress bars.
  Try visiting `/dashboard/courses` or `/admin` directly — both
  redirect to `/unauthorized`.
- **Instructor**: sign in as `hannah.whitfield@example.com` →
  `/dashboard/courses` shows only the courses she teaches (not
  Marcus Ferreira's). `/dashboard/learning` and `/admin` redirect to
  `/unauthorized`.
- **Administrator**: sign in as `admin@studynest.example` → `/admin`
  shows platform-wide counts. `/dashboard/learning` and
  `/dashboard/courses` redirect to `/unauthorized` (an admin has no
  personal enrolments or courses).
- **New account**: register a fresh student or instructor account to
  see the genuine empty state on each dashboard.

## 19. Security limitations

- No email verification — a registered email is trusted without
  confirming the registrant controls it.
- No password reset flow.
- No multi-factor authentication.
- Brute-force protection is account-keyed only (§13) — no IP-based
  component yet.
- Single session duration for everyone; no "remember me" vs. short
  session distinction.
- No "log out of all devices" control.
- The `npm audit` finding documented in `docs/QA_REPORT.md` (a ReDoS in
  Prisma's own CLI dependency chain, not reachable from the deployed
  app) remains open for the same reasons given there.

## 20. Future security improvements

In rough priority order for a real production deployment: email
verification before granting full access; a password-reset flow (time-
limited, single-use token, same opaque-token-plus-digest pattern as
sessions); IP-based rate limiting as a second throttling signal
alongside the existing per-account lockout; multi-factor authentication
for instructor/admin accounts; "log out everywhere" (delete all
`Session` rows for a user); structured audit logging of authentication
events; and moving login-attempt/session storage to a shared store
(e.g. Redis or the production Postgres database itself) once the app
runs across more than one server instance.

## 21. Day 3: course/lesson authorization built on this foundation

Day 3 added `src/server/auth/course-authorization.ts` as a sibling to
`current-user.ts` - same philosophy (central, server-only, every
service calls through it rather than re-implementing checks), applied
to a resource with ownership instead of just a role:

- `requireWriteActor`/`requireInstructorActor` reuse the exact
  `getCurrentUser()` session validation this file documents - Day 3
  introduces no second notion of "who is logged in."
- `assertCanManageCourse` extends the role check this document
  describes with an ownership check, and a deliberate refinement:
  denying a non-owner access to someone else's **draft** returns the
  same `404` a nonexistent course would, never a `403` - otherwise an
  instructor could fingerprint other instructors' unpublished draft
  slugs by the status code alone, the same category of enumeration
  risk §5 above designs login around. Published courses, whose
  existence is already public, get a plain `403` instead.
- API routes (`src/app/api/...`) are new for Day 3 and don't get
  Server Actions' built-in Origin check automatically - §14's CSRF
  reasoning is reproduced by hand for them in
  `src/lib/api/mutation-request.ts`, same fail-closed policy, same
  reason.

Full policy table, endpoint-by-endpoint behaviour, and request/response
examples: `docs/API.md`. The underlying session/cookie/CSRF mechanics
described in this file are unchanged by Day 3 - only applied to a new
kind of protected resource.

## 22. Day 4: enrolment and lesson-entitlement authorization

Day 4 adds a third kind of protected resource - lesson content gated by
enrolment, not just role or ownership - and extends, rather than
replaces, the Day 2/3 foundation:

- `requireUser()` still gates every `/learn/*` page (`proxy.ts`'s
  matcher now includes it, same non-authoritative early-redirect role
  as for `/dashboard/*`/`/admin/*` - §10). `ProtectedContentGuard`
  (§15) wraps the lesson player too, so logging out and pressing Back
  from a lesson page behaves identically to any other protected page:
  tested in `tests/e2e/learning.spec.ts` alongside the existing
  logout/Back coverage in `tests/e2e/auth.spec.ts`.
- **Course visibility is always the outer gate, and an enrolment never
  overrides it.** `hasFullLessonAccess`/`getLessonForLearner`
  (`src/server/services/lesson-service.ts`) call `assertCanView` first,
  exactly as every Day 3 course/lesson read does, and only then ask
  "is this actor additionally entitled to full content" (owner, admin,
  or an enrolled `STUDENT` on a currently-`PUBLISHED` course). An
  instructor unpublishing a course mid-session immediately revokes a
  previously-enrolled student's access on their very next request -
  publication state is re-read every time, never cached from an
  earlier check - while their completion history is untouched and
  reappears on republication. Full reasoning and the composite-FK
  database design behind `LessonCompletion`: `docs/DATABASE.md`.
- Completion mutations (`setLessonCompletion`) apply one further rule
  on top: only a `STUDENT` may write a completion record at all - an
  owning instructor or admin previewing a lesson gets `403 FORBIDDEN`
  on the mutation, which is how "preview never creates a completion
  record" is actually enforced, not merely documented.
- `POST /api/courses/[slug]/enroll` and
  `PUT .../lessons/[lessonId]/completion` reuse
  `assertTrustedOrigin`/`parseJsonBody` exactly like every Day 3
  mutation - no new CSRF policy.

Endpoint-by-endpoint behaviour and the entitlement-composition rule in
full: `docs/API.md` §10, §15-16.

## 23. Day 6: role changes and session revocation

`validateSession`/`sessionRepository.findByTokenHash` already re-join
the live `users` row on every single authenticated request - this
predates Day 6 and was never a cached/stale role lookup. A role change
therefore already takes effect on the affected user's very next
request, with zero Day 6 code involved. Day 6 adds one further,
explicit guarantee on top: a **genuine** role change
(`changeUserRole`) additionally deletes every one of the target's
existing `Session` rows in the same step, forcing a clean re-login
rather than leaving their old cookie merely "technically revalidated
with a new role" on their next click. A **no-op** change (requested
role equals current role) does not revoke sessions - see
`docs/ADMIN.md` for the full policy and
`tests/integration/admin-role-service.test.ts` for the behavioural
proof of both cases. The administrator performing a role change on
someone else is never affected - only the target's sessions are
touched.

Self-demotion is blocked entirely (§`docs/ADMIN.md`), and the platform
can never be left with zero administrators, including under genuine
concurrent reciprocal demotion attempts (tested directly, not merely
asserted) - see `docs/ADMIN.md` "Role-transition policy."
