import { test, expect, type Page } from "@playwright/test";

function uniqueEmail(label: string) {
  return `ui-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

async function registerInstructor(page: Page, label: string) {
  const email = uniqueEmail(label);
  await page.goto("/register");
  await page.getByLabel("Full name").fill(`UI Instructor ${label}`);
  await page.getByLabel("Email address").fill(email);
  await page
    .getByRole("radiogroup", { name: "Account type" })
    .getByText("Instructor")
    .click();
  await page.getByLabel("Password", { exact: true }).fill("SecurePass123!");
  await page.getByLabel("Confirm password").fill("SecurePass123!");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/dashboard/courses");
  return email;
}

// Browser-native confirm() dialogs must be accepted/dismissed via the
// page's "dialog" event - they're outside the DOM entirely.
function autoAcceptDialogs(page: Page) {
  page.on("dialog", (dialog) => dialog.accept());
}

test.describe("Instructor course management", () => {
  test("creates a course, adds a lesson, publishes it, and it becomes publicly visible", async ({
    page,
  }) => {
    await registerInstructor(page, "lifecycle");

    await page.getByRole("link", { name: "Create course" }).click();
    await page.waitForURL("**/dashboard/courses/new");

    const title = `Playwright Course ${Date.now()}`;
    await page.getByLabel("Course title").fill(title);
    await page
      .getByLabel("Description")
      .fill(
        "A course created by a Playwright browser test to verify the full lifecycle.",
      );
    await page.getByLabel("Price (USD)").fill("29.99");
    await page.getByRole("button", { name: "Create draft course" }).click();
    await page.waitForURL("**/dashboard/courses/*/edit*");

    await expect(page.getByText("Draft", { exact: true })).toBeVisible();

    await page.getByLabel("Lesson title").fill("Introduction");
    await page
      .getByLabel("Content")
      .fill("This is the introductory lesson content for the Playwright test course.");
    await page.getByRole("button", { name: "Add lesson" }).click();
    await page.waitForURL(/lessonAdded=1/);
    await expect(page.getByText("Introduction", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Publish" }).click();
    await page.waitForURL(/published=1/);
    await expect(page.getByText("Published", { exact: true }).first()).toBeVisible();

    const slugMatch = page.url().match(/courses\/([^/]+)\/edit/);
    const slug = slugMatch?.[1];
    expect(slug).toBeTruthy();

    await page.goto(`/courses/${slug}`);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.getByText("Introduction", { exact: true })).toBeVisible();
  });

  test("shows inline validation errors and preserves entered values", async ({
    page,
  }) => {
    await registerInstructor(page, "validation");
    await page.goto("/dashboard/courses/new");

    await page.getByLabel("Course title").fill("Hi");
    await page.getByLabel("Description").fill("Too short");
    await page.getByLabel("Price (USD)").fill("49.00");
    await page.getByRole("button", { name: "Create draft course" }).click();

    await expect(page.getByText(/at least 5 characters/)).toBeVisible();
    await expect(page.getByLabel("Price (USD)")).toHaveValue("49.00");
  });

  test("deletes a course after a confirmation dialog", async ({ page }) => {
    autoAcceptDialogs(page);
    await registerInstructor(page, "delete");
    await page.goto("/dashboard/courses/new");

    const title = `Deletable Course ${Date.now()}`;
    await page.getByLabel("Course title").fill(title);
    await page
      .getByLabel("Description")
      .fill("This course exists only to be deleted by this Playwright test.");
    await page.getByLabel("Price (USD)").fill("10.00");
    await page.getByRole("button", { name: "Create draft course" }).click();
    await page.waitForURL("**/dashboard/courses/*/edit*");

    await page.getByRole("button", { name: "Delete course" }).click();
    await page.waitForURL("**/dashboard/courses?deleted=1");
    await expect(page.getByText("Course deleted.")).toBeVisible();
    await expect(page.getByText(title)).not.toBeVisible();
  });

  test("a nonexistent course slug shows the branded not-found page", async ({ page }) => {
    await page.goto("/courses/this-slug-does-not-exist-anywhere");
    await expect(page.getByRole("heading", { name: "Course not found" })).toBeVisible();
  });

  test("an instructor cannot open another instructor's draft course-edit page - a genuine 404 at the actual page route, not just the underlying service call", async ({
    page,
    browser,
  }) => {
    // This exact concealment rule (non-owning instructor + draft ->
    // 404, not 403) is already proven at the service layer
    // (tests/integration/course-ownership.test.ts). What that coverage
    // does NOT prove is that the real page ROUTE - the actual component
    // a browser requests - maps the thrown ServiceError to a genuine
    // HTTP 404 via `notFound()` rather than, say, an uncaught error or
    // a 200 with an empty page. Closing that gap was raised directly by
    // an independent review of this day's manual test evidence
    // (docs/MANUAL_TESTS.md), which found the original X2 check
    // reflected a lapsed session rather than a real authorization
    // denial - this test exercises the real page route with a
    // genuinely active session on both sides instead.
    await registerInstructor(page, "ownership-a");
    const title = `Ownership Guard Course ${Date.now()}`;
    await page.goto("/dashboard/courses/new");
    await page.getByLabel("Course title").fill(title);
    await page
      .getByLabel("Description")
      .fill("A disposable draft course used only to verify cross-instructor denial.");
    await page.getByLabel("Price (USD)").fill("0.00");
    await page.getByRole("button", { name: "Create draft course" }).click();
    await page.waitForURL("**/dashboard/courses/*/edit*");
    const slug = page.url().split("/dashboard/courses/")[1].split("/edit")[0];

    // A genuinely separate browser context, not a new tab in the same
    // one - same reasoning as admin-and-covers.spec.ts's registration
    // helper: a shared cookie jar would carry instructor A's session.
    const instructorBContext = await browser.newContext();
    const instructorBPage = await instructorBContext.newPage();
    await registerInstructor(instructorBPage, "ownership-b");

    // Confirm instructor B's own session is genuinely active before the
    // real check - the exact precondition the independent review asked
    // for, so this result reflects authorisation denial, not a lapsed
    // session being mistaken for one.
    await instructorBPage.goto("/dashboard/courses");
    await expect(instructorBPage).toHaveURL(/\/dashboard\/courses$/);

    const response = await instructorBPage.goto(`/dashboard/courses/${slug}/edit`);
    expect(response?.status()).toBe(404);
    await expect(
      instructorBPage.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();

    await instructorBContext.close();
  });

  test("reordering lessons persists the new order after a reload", async ({ page }) => {
    await registerInstructor(page, "reorder");
    await page.goto("/dashboard/courses/new");
    await page.getByLabel("Course title").fill(`Reorder Course ${Date.now()}`);
    await page
      .getByLabel("Description")
      .fill("A course used to verify lesson reordering persists after reload.");
    await page.getByLabel("Price (USD)").fill("15.00");
    await page.getByRole("button", { name: "Create draft course" }).click();
    await page.waitForURL("**/dashboard/courses/*/edit*");

    for (const lessonTitle of ["First Lesson", "Second Lesson"]) {
      await page.getByLabel("Lesson title").fill(lessonTitle);
      await page
        .getByLabel("Content")
        .fill(`Content for ${lessonTitle}, used only in this reorder test.`);
      await page.getByRole("button", { name: "Add lesson" }).click();
      await page.waitForURL(/lessonAdded=1/);
    }

    await page.getByRole("button", { name: /Move "Second Lesson" up/ }).click();
    await page.waitForLoadState("networkidle");
    await page.reload();

    const lessonTitles = page.locator("li p.font-semibold");
    await expect(lessonTitles.first()).toHaveText("Second Lesson");
  });
});

test.describe("Administrator course management", () => {
  test("an administrator can reach and use the course-management listing", async ({
    page,
  }) => {
    // Uses the seeded fictional admin account (docs/AUTH.md §17) - a
    // read-only navigation check, so it's safe to run alongside other
    // parallel tests without mutating shared course data.
    await page.goto("/login");
    await page.getByLabel("Email address").fill("admin@studynest.example");
    await page.getByLabel("Password", { exact: true }).fill("StudyNestAdmin123!");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/admin");

    // Day 6 replaced the old standalone "Manage courses" link with a
    // shared Overview/Users/Courses tab nav (AdminNav) across all three
    // admin screens - see docs/DESIGN_SYSTEM.md "Course covers and
    // administration (Day 6)".
    await page.getByRole("link", { name: "Courses" }).click();
    await page.waitForURL("**/admin/courses");
    await expect(page.getByRole("heading", { name: "Manage courses" })).toBeVisible();
    // The seeded Day 1 catalogue guarantees at least one course exists. Each
    // row's "Manage" link carries an `aria-label` naming its own course
    // (Day 6), so a screen-reader user tabbing through the table hears a
    // distinct destination per row instead of "Manage" repeated with no way
    // to tell rows apart.
    await expect(
      page.getByRole("link", { name: "Manage Modern JavaScript Foundations" }),
    ).toBeVisible();
  });
});
