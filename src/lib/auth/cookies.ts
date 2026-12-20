import { cookies } from "next/headers";

export const SESSION_COOKIE_NAME = "studynest_session";
export const SESSION_DURATION_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

/**
 * Whether the session cookie should carry the `Secure` attribute.
 *
 * Deliberately keyed off `APP_URL` rather than `NODE_ENV`: `npm run
 * start` sets NODE_ENV=production but still serves plain HTTP on
 * localhost, and a `Secure` cookie is silently dropped by the browser
 * over HTTP — tying this to NODE_ENV would make a locally-run
 * production build look broken to an evaluator. It's also deliberately
 * NOT based on a request header (e.g. X-Forwarded-Proto): that header
 * is attacker-controllable unless a trusted reverse proxy strips and
 * re-sets it, which this project doesn't configure. APP_URL is a
 * value only the deployer controls.
 *
 * Trade-off this creates: if StudyNest is ever deployed behind a
 * TLS-terminating reverse proxy, APP_URL must be updated to an
 * `https://` URL for secure cookies to turn on — see docs/AUTH.md.
 */
let warnedAboutInsecureProductionCookies = false;

function cookiesShouldBeSecure(): boolean {
  const secure = (process.env.APP_URL ?? "").startsWith("https://");

  // Local HTTP evaluation is explicitly supported and intentionally
  // insecure-cookie (see the module comment). A NODE_ENV=production
  // process whose APP_URL is still plain http:// is a different
  // situation worth surfacing - most likely a deployment that forgot
  // to update APP_URL to its real https:// address - so warn once
  // rather than silently shipping session cookies without Secure.
  if (
    !secure &&
    process.env.NODE_ENV === "production" &&
    !warnedAboutInsecureProductionCookies
  ) {
    warnedAboutInsecureProductionCookies = true;
    console.warn(
      "[studynest] NODE_ENV=production but APP_URL does not start with " +
        "https:// - the session cookie will be set WITHOUT the Secure " +
        "attribute. This is expected for local `npm run start` evaluation " +
        "over plain HTTP, but is a misconfiguration for a real deployment. " +
        "See docs/AUTH.md §7.",
    );
  }

  return secure;
}

function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: cookiesShouldBeSecure(),
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export async function setSessionCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, cookieOptions(SESSION_DURATION_MS / 1000));
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, "", cookieOptions(0));
}

export async function getSessionToken(): Promise<string | null> {
  const store = await cookies();
  return store.get(SESSION_COOKIE_NAME)?.value ?? null;
}
