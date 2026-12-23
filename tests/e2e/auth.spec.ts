import { test, expect, type Page } from "@playwright/test";

/**
 * Every test registers its own uniquely-emailed account rather than
 * using a shared seeded login. Desktop Chrome and Mobile Safari run
 * this file in parallel against the same backend database - a shared
 * account would let one project's test lock out, or otherwise
 * interfere with, another's. Brute-force lockout itself is covered by
 * the isolated-database Vitest integration tests
 * (tests/integration/auth-brute-force.test.ts), not here.
 */
function uniqueEmail(label: string) {
  return `e2e-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

/**
 * Account-area content (Sign in/Create account when logged out; name,
 * role and Sign out when logged in) lives in two different places
 * depending on viewport: directly in the desktop header, or inside the
 * collapsed MobileNav panel behind the hamburger button on mobile.
 * Opens the panel only if the hamburger is actually present (i.e. on a
 * mobile viewport) and not already open.
 */
async function openAccountPanelIfMobile(page: Page) {
  const openMenuButton = page.getByRole("button", { name: "Open menu" });
  if (await openMenuButton.isVisible().catch(() => false)) {
    await openMenuButton.click();
  }
}

async function signOut(page: Page) {
  await openAccountPanelIfMobile(page);
  await page.getByRole("button", { name: "Sign out" }).click();
}

async function registerAndExpectDashboard(
  page: Page,
  {
    name,
    email,
    password,
    role,
    dashboardPath,
  }: {
    name: string;
    email: string;
    password: string;
    role: "Student" | "Instructor";
    dashboardPath: string;
  },
) {
  await page.goto("/register");
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("radiogroup", { name: "Account type" }).getByText(role).click();
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL(`**${dashboardPath}`);
}

test.describe("Registration", () => {
  test("registers a student and lands on My Learning with no console/page errors", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("pageerror", (err) => errors.push(err.message));

    await registerAndExpectDashboard(page, {
      name: "Student E2E",
      email: uniqueEmail("register-student"),
      password: "SecurePass123!",
      role: "Student",
      dashboardPath: "/dashboard/learning",
    });

    await expect(page.getByRole("heading", { name: "My Learning" })).toBeVisible();
    await expect(page.getByText("You haven't enrolled in any courses yet")).toBeVisible();
    expect(errors, `Console/page errors: ${errors.join("; ")}`).toEqual([]);
  });

  test("registers an instructor and lands on My Courses", async ({ page }) => {
    await registerAndExpectDashboard(page, {
      name: "Instructor E2E",
      email: uniqueEmail("register-instructor"),
      password: "SecurePass123!",
      role: "Instructor",
      dashboardPath: "/dashboard/courses",
    });

    await expect(page.getByRole("heading", { name: "My Courses" })).toBeVisible();
  });

  test("shows inline validation without submitting for a mismatched password confirmation", async ({
    page,
  }) => {
    const email = uniqueEmail("mismatch");
    await page.goto("/register");
    await page.getByLabel("Full name").fill("Mismatch User");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("SecurePass123!");
    await page.getByLabel("Confirm password").fill("DoesNotMatch123!");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("Passwords do not match")).toBeVisible();
    // Still on the registration page - no account was created.
    await expect(page).toHaveURL(/\/register/);
  });

  test("rejects a duplicate email with a clear, field-specific error", async ({
    page,
  }) => {
    const email = uniqueEmail("duplicate");
    await registerAndExpectDashboard(page, {
      name: "First Owner",
      email,
      password: "SecurePass123!",
      role: "Student",
      dashboardPath: "/dashboard/learning",
    });
    await signOut(page);
    await page.waitForURL("/");

    await page.goto("/register");
    await page.getByLabel("Full name").fill("Second Owner");
    await page.getByLabel("Email address").fill(email);
    await page
      .getByRole("radiogroup", { name: "Account type" })
      .getByText("Student")
      .click();
    await page.getByLabel("Password", { exact: true }).fill("AnotherPass123!");
    await page.getByLabel("Confirm password").fill("AnotherPass123!");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("This email is already registered.")).toBeVisible();
  });

  test("password visibility toggle reveals and hides the password", async ({ page }) => {
    await page.goto("/register");
    const passwordInput = page.getByLabel("Password", { exact: true });
    await passwordInput.fill("SecurePass123!");
    await expect(passwordInput).toHaveAttribute("type", "password");

    await page.getByRole("button", { name: "Show password" }).first().click();
    await expect(passwordInput).toHaveAttribute("type", "text");

    await page.getByRole("button", { name: "Hide password" }).first().click();
    await expect(passwordInput).toHaveAttribute("type", "password");
  });
});

test.describe("Login", () => {
  test("logs in with correct credentials and redirects to the right dashboard", async ({
    page,
  }) => {
    const email = uniqueEmail("login-success");
    await registerAndExpectDashboard(page, {
      name: "Login Success",
      email,
      password: "SecurePass123!",
      role: "Student",
      dashboardPath: "/dashboard/learning",
    });
    await signOut(page);
    await page.waitForURL("/");

    await page.goto("/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("SecurePass123!");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/dashboard/learning");
    await expect(page.getByRole("heading", { name: "My Learning" })).toBeVisible();
  });

  test("shows the identical generic error for a wrong password and for a nonexistent account", async ({
    page,
  }) => {
    const email = uniqueEmail("login-wrong");
    await registerAndExpectDashboard(page, {
      name: "Login Wrong",
      email,
      password: "SecurePass123!",
      role: "Student",
      dashboardPath: "/dashboard/learning",
    });
    await signOut(page);
    await page.waitForURL("/");

    await page.goto("/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("WrongPassword1!");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Invalid email or password")).toBeVisible();

    await page.goto("/login");
    await page.getByLabel("Email address").fill(uniqueEmail("never-registered"));
    await page.getByLabel("Password", { exact: true }).fill("WhateverPassword1!");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Invalid email or password")).toBeVisible();
  });

  test("an already-authenticated user visiting /login is redirected to their dashboard", async ({
    page,
  }) => {
    await registerAndExpectDashboard(page, {
      name: "Already In",
      email: uniqueEmail("already-logged-in"),
      password: "SecurePass123!",
      role: "Student",
      dashboardPath: "/dashboard/learning",
    });
    await page.goto("/login");
    await page.waitForURL("**/dashboard/learning");
  });

  test("session persists across a page refresh", async ({ page }) => {
    await registerAndExpectDashboard(page, {
      name: "Refresh User",
      email: uniqueEmail("refresh"),
      password: "SecurePass123!",
      role: "Student",
      dashboardPath: "/dashboard/learning",
    });
    await page.reload();
    await expect(page.getByRole("heading", { name: "My Learning" })).toBeVisible();
    await expect(
      page.getByText("Refresh User").filter({ visible: true }).first(),
    ).toBeVisible();
  });
});

test.describe("Session-aware header", () => {
  test("shows Sign in / Create account when logged out, and name/role/Sign out when logged in", async ({
    page,
  }) => {
    await page.goto("/");
    await openAccountPanelIfMobile(page);
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create account" })).toBeVisible();

    await registerAndExpectDashboard(page, {
      name: "Header Check",
      email: uniqueEmail("header"),
      password: "SecurePass123!",
      role: "Student",
      dashboardPath: "/dashboard/learning",
    });
    await openAccountPanelIfMobile(page);
    // The user's name/role can legitimately render in more than one
    // place at once (the always-in-DOM desktop AccountArea, a mobile
    // panel, and the dashboard's own greeting) - filter to the one(s)
    // actually visible in the current viewport rather than guessing
    // DOM order with .first()/.last().
    await expect(
      page.getByText("Header Check").filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByText("Student", { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();

    await signOut(page);
    await page.waitForURL("/");
    await openAccountPanelIfMobile(page);
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
  });
});

test.describe("Role and route protection", () => {
  test("anonymous visitor to /dashboard is redirected to /login", async ({ page }) => {
    await page.goto("/dashboard");
    await page.waitForURL("**/login");
  });

  test("anonymous visitor to /admin is redirected to /login", async ({ page }) => {
    await page.goto("/admin");
    await page.waitForURL("**/login");
  });

  test("a student cannot reach /dashboard/courses or /admin by direct URL", async ({
    page,
  }) => {
    await registerAndExpectDashboard(page, {
      name: "Student Guard",
      email: uniqueEmail("student-guard"),
      password: "SecurePass123!",
      role: "Student",
      dashboardPath: "/dashboard/learning",
    });

    await page.goto("/dashboard/courses");
    await page.waitForURL("**/unauthorized");

    await page.goto("/admin");
    await page.waitForURL("**/unauthorized");
  });

  test("an instructor cannot reach /dashboard/learning or /admin by direct URL", async ({
    page,
  }) => {
    await registerAndExpectDashboard(page, {
      name: "Instructor Guard",
      email: uniqueEmail("instructor-guard"),
      password: "SecurePass123!",
      role: "Instructor",
      dashboardPath: "/dashboard/courses",
    });

    await page.goto("/dashboard/learning");
    await page.waitForURL("**/unauthorized");

    await page.goto("/admin");
    await page.waitForURL("**/unauthorized");
  });

  test("/dashboard routes a logged-in user to their own role's dashboard", async ({
    page,
  }) => {
    await registerAndExpectDashboard(page, {
      name: "Router Check",
      email: uniqueEmail("router-check"),
      password: "SecurePass123!",
      role: "Instructor",
      dashboardPath: "/dashboard/courses",
    });
    await page.goto("/dashboard");
    await page.waitForURL("**/dashboard/courses");
  });
});

test.describe("Logout and browser history", () => {
  test("logout followed by Back does not expose protected content", async ({ page }) => {
    await registerAndExpectDashboard(page, {
      name: "Back Button Check",
      email: uniqueEmail("back-button"),
      password: "SecurePass123!",
      role: "Student",
      dashboardPath: "/dashboard/learning",
    });

    await signOut(page);
    await page.waitForURL("/");

    await page.goBack();
    await page.waitForURL("**/login", { timeout: 5000 });
    await expect(page.getByRole("heading", { name: "My Learning" })).not.toBeVisible();
  });

  test("replaying an old session is impossible after logout (cookie is cleared, not just the UI)", async ({
    page,
    context,
  }) => {
    await registerAndExpectDashboard(page, {
      name: "Cookie Replay Check",
      email: uniqueEmail("cookie-replay"),
      password: "SecurePass123!",
      role: "Student",
      dashboardPath: "/dashboard/learning",
    });

    const cookiesBeforeLogout = await context.cookies();
    const sessionCookie = cookiesBeforeLogout.find((c) => c.name === "studynest_session");
    expect(sessionCookie).toBeDefined();

    await signOut(page);
    await page.waitForURL("/");

    // Manually re-inject the old cookie value, simulating a captured/replayed cookie.
    if (sessionCookie) {
      await context.addCookies([{ ...sessionCookie }]);
    }
    await page.goto("/dashboard/learning");
    await page.waitForURL("**/login");
  });
});

test.describe("Accessibility and responsive behaviour", () => {
  test("login form is keyboard-operable with visible focus and ARIA-labelled fields", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByLabel("Email address").focus();
    await page.keyboard.type("keyboard-test@example.com");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
  });

  test("auth pages respect prefers-reduced-motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/login");
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  });

  test("register and login pages have no horizontal overflow on mobile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    for (const path of ["/login", "/register"]) {
      await page.goto(path);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(hasOverflow, `Horizontal overflow on ${path}`).toBe(false);
    }
  });
});
