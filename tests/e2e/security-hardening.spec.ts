import { test, expect } from "@playwright/test";

/**
 * Day 7 reliability/security regression: global security headers, the
 * branded root 404, and a CSP-violation-free pass through the app's
 * main journeys. The `(site)`/root `error.tsx` boundaries are verified
 * manually rather than here - triggering a genuine render-time
 * exception would require shipping fault-injection code (an actual
 * route that deliberately throws) into the production bundle, which
 * docs/SECURITY.md explicitly documents as the reason this one boundary
 * is manually, not automatically, regression-tested; see that file's
 * "Test-environment isolation" / error-handling sections for the exact
 * manual verification performed and its result.
 */
test.describe("Security headers and CSP", () => {
  test("every response carries the documented baseline security headers", async ({
    request,
  }) => {
    const response = await request.get("/");
    expect(response.status()).toBe(200);
    const headers = response.headers();

    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["permissions-policy"]).toContain("camera=()");
    expect(headers["content-security-policy"]).toBeTruthy();
    expect(headers["x-powered-by"]).toBeUndefined();
  });

  test("API responses also carry the same baseline headers", async ({ request }) => {
    const response = await request.get("/api/courses");
    expect(response.status()).toBe(200);
    const headers = response.headers();
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["content-security-policy"]).toBeTruthy();
  });

  test("the CSP blocks third-party origins while allowing this app's own resources, and sets the documented restrictive directives", async ({
    request,
  }) => {
    const response = await request.get("/");
    const csp = response.headers()["content-security-policy"];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
  });

  test("a real browser session produces zero CSP-violation console errors across the homepage, auth, and a course detail page with a real cover image", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/");
    await page.waitForTimeout(300);
    await page.goto("/login");
    await page.waitForTimeout(300);
    await page.goto("/courses/python-for-data-analysis");
    await page.waitForTimeout(300);

    const cspViolations = errors.filter((e) => /content security policy|csp/i.test(e));
    expect(cspViolations, `CSP violations found: ${cspViolations.join("; ")}`).toEqual(
      [],
    );
  });
});

test.describe("Branded root 404", () => {
  test("an unknown route returns a genuine 404 status with the branded not-found page", async ({
    page,
    request,
  }) => {
    const response = await request.get("/this-route-does-not-exist-abc123");
    expect(response.status()).toBe(404);

    await page.goto("/this-route-does-not-exist-abc123");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Browse courses" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Go home" })).toBeVisible();

    // Still has the normal site chrome - a reviewer never lands on a
    // dead end with no way to navigate elsewhere.
    await expect(page.getByRole("link", { name: "StudyNest" }).first()).toBeVisible();
  });

  test("the existing course-specific not-found page is unaffected by the new root-level one", async ({
    request,
  }) => {
    const response = await request.get("/courses/this-course-does-not-exist-abc123");
    expect(response.status()).toBe(404);
  });
});
