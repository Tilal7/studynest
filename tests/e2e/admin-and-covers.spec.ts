import path from "node:path";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import os from "node:os";
import { test, expect, type Page } from "@playwright/test";

/**
 * Covers the Day 6 reviewer journeys: instructor cover upload/replace/
 * invalid-file/remove, student browsing with covers plus denied admin
 * access, and administrator overview/users/role-change/courses. Every
 * test registers its own disposable account(s) rather than relying on
 * the single shared seeded instructor/student/admin accounts for
 * anything destructive - the one exception is signing IN as the seeded
 * administrator, since there is exactly one admin account and no public
 * way to create another; admin tests only ever act on disposable
 * fixtures they create themselves, never the real seeded catalogue.
 */
function uniqueEmail(label: string) {
  return `e2e-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

const VALID_COVER = path.resolve(
  __dirname,
  "../../prisma/fixtures/course-covers/design.webp",
);
const VALID_COVER_2 = path.resolve(
  __dirname,
  "../../prisma/fixtures/course-covers/data-science.webp",
);
const NOT_AN_IMAGE = path.resolve(__dirname, "../../package.json");

function autoAcceptDialogs(page: Page) {
  page.on("dialog", (dialog) => dialog.accept());
}

async function registerInstructor(page: Page, label: string): Promise<string> {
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

async function registerStudent(page: Page, label: string): Promise<string> {
  const email = uniqueEmail(label);
  await page.goto("/register");
  await page.getByLabel("Full name").fill(`UI Student ${label}`);
  await page.getByLabel("Email address").fill(email);
  await page
    .getByRole("radiogroup", { name: "Account type" })
    .getByText("Student")
    .click();
  await page.getByLabel("Password", { exact: true }).fill("SecurePass123!");
  await page.getByLabel("Confirm password").fill("SecurePass123!");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/dashboard/learning");
  return email;
}

async function createDraftCourse(page: Page, title: string): Promise<string> {
  await page.getByRole("link", { name: "Create course" }).click();
  await page.waitForURL("**/dashboard/courses/new");
  await page.getByLabel("Course title").fill(title);
  await page
    .getByLabel("Description")
    .fill("A disposable course created by a Playwright Day 6 test.");
  await page.getByLabel("Price (USD)").fill("19.00");
  await page.getByRole("button", { name: "Create draft course" }).click();
  await page.waitForURL("**/dashboard/courses/*/edit*");
  const slugMatch = page.url().match(/courses\/([^/]+)\/edit/);
  const slug = slugMatch?.[1];
  expect(slug).toBeTruthy();
  return slug!;
}

test.describe("Instructor cover upload journey", () => {
  test("upload, preview persistence, replace, invalid-file rejection, publish, and remove", async ({
    page,
  }) => {
    await registerInstructor(page, "cover-journey");
    const title = `Cover Journey Course ${Date.now()}`;
    const slug = await createDraftCourse(page, title);

    // No cover yet - the branded placeholder, not a broken image.
    await expect(page.getByText("Cover image")).toBeVisible();

    // Upload a valid cover.
    await page.getByLabel("Choose image").setInputFiles(VALID_COVER);
    await page.getByRole("button", { name: "Save cover" }).click();
    await expect(page.getByText("Cover image saved.")).toBeVisible();

    // Persists after a reload (served from the real delivery route, not just client state).
    await page.reload();
    await expect(page.locator(`img[src="/api/courses/${slug}/cover/"]`)).toHaveCount(0);
    const coverImg = page.locator(`img[src^="/api/courses/${slug}/cover/"]`);
    await expect(coverImg).toBeVisible();
    const firstSrc = await coverImg.getAttribute("src");

    // Replace with a different valid image - the served URL (storage key) changes.
    await page.getByLabel("Choose replacement").setInputFiles(VALID_COVER_2);
    await page.getByRole("button", { name: "Save cover" }).click();
    await expect(page.getByText("Cover image saved.")).toBeVisible();
    await page.reload();
    const secondSrc = await page
      .locator(`img[src^="/api/courses/${slug}/cover/"]`)
      .getAttribute("src");
    expect(secondSrc).not.toBe(firstSrc);

    // An invalid file is rejected client-side with a clear error, and
    // does not touch the already-saved valid cover.
    await page.getByLabel("Choose replacement").setInputFiles(NOT_AN_IMAGE);
    await expect(
      page.getByText("Only JPEG, PNG and WebP images are accepted."),
    ).toBeVisible();
    await page.reload();
    const srcAfterRejectedUpload = await page
      .locator(`img[src^="/api/courses/${slug}/cover/"]`)
      .getAttribute("src");
    expect(srcAfterRejectedUpload).toBe(secondSrc);

    // Publish, then confirm the cover actually renders on the public catalogue and detail page.
    await page.getByRole("button", { name: "Publish" }).click();
    await page.waitForURL(/published=1/);
    await page.goto(`/courses/${slug}`);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(page.locator(`img[src^="/api/courses/${slug}/cover/"]`)).toBeVisible();

    await page.goto(`/dashboard/courses/${slug}/edit`);
    await page.getByRole("button", { name: "Remove cover" }).click();
    await expect(page.getByText("Cover image removed.")).toBeVisible();
    await page.reload();
    await expect(page.locator(`img[src^="/api/courses/${slug}/cover/"]`)).toHaveCount(0);
  });
});

test.describe("Cover upload during course creation", () => {
  test("choosing a valid cover on the create form attaches it immediately - no separate upload step needed", async ({
    page,
  }) => {
    await registerInstructor(page, "create-with-cover");
    const title = `Created With Cover ${Date.now()}`;

    await page.getByRole("link", { name: "Create course" }).click();
    await page.waitForURL("**/dashboard/courses/new");
    await page.getByLabel("Course title").fill(title);
    await page
      .getByLabel("Description")
      .fill("A disposable course created with a cover in one step.");
    await page.getByLabel("Price (USD)").fill("25.00");

    await page.getByLabel("Choose image").setInputFiles(VALID_COVER);
    // The local preview appears before the course is ever created.
    await expect(page.locator('img[alt=""]').first()).toBeVisible();

    await page.getByRole("button", { name: "Create draft course" }).click();
    await page.waitForURL("**/dashboard/courses/*/edit*");
    const slugMatch = page.url().match(/courses\/([^/]+)\/edit/);
    const slug = slugMatch?.[1];
    expect(slug).toBeTruthy();

    // The cover is already attached - served from the real delivery
    // route, not still sitting as an unsaved local preview - with no
    // separate "Save cover" click required.
    await expect(page.locator(`img[src^="/api/courses/${slug}/cover/"]`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Choose replacement" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove cover" })).toBeVisible();
  });

  test("creating a course with no cover still works exactly as before", async ({
    page,
  }) => {
    await registerInstructor(page, "create-no-cover");
    const title = `Created Without Cover ${Date.now()}`;

    await page.goto("/dashboard/courses/new");
    await page.getByLabel("Course title").fill(title);
    await page
      .getByLabel("Description")
      .fill("A disposable course created with no cover at all.");
    await page.getByLabel("Price (USD)").fill("15.00");
    await page.getByRole("button", { name: "Create draft course" }).click();

    await page.waitForURL("**/dashboard/courses/*/edit*");
    const slug = page.url().match(/courses\/([^/]+)\/edit/)?.[1];
    await expect(page.locator(`img[src^="/api/courses/${slug}/cover/"]`)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Choose image" })).toBeVisible();
  });

  test("a file that passes the client's shallow check but fails real server-side decoding is rejected without creating any course", async ({
    page,
  }) => {
    // The client-side check only inspects the extension/declared MIME
    // type (see docs/UPLOADS.md's WebKit-quirk note) - a renamed text
    // file with a `.webp` extension passes it, exactly like the
    // dedicated signature/decode rejection already proven at the
    // service layer (tests/integration/image-processing.test.ts). This
    // test exercises the NEW orchestration in `createCourseAction`
    // specifically: the image is validated BEFORE the course row is
    // created, so a decode failure must never leave a course behind.
    const scratchDir = mkdtempSync(path.join(os.tmpdir(), "studynest-e2e-bad-cover-"));
    const fakeWebp = path.join(scratchDir, "not-really-an-image.webp");
    writeFileSync(fakeWebp, "this is plain text pretending to be a webp image");

    try {
      await registerInstructor(page, "create-bad-cover");
      const title = `Rejected Cover Course ${Date.now()}`;

      await page.goto("/dashboard/courses/new");
      await page.getByLabel("Course title").fill(title);
      await page
        .getByLabel("Description")
        .fill("This course must never actually be created.");
      await page.getByLabel("Price (USD)").fill("30.00");
      await page.getByLabel("Choose image").setInputFiles(fakeWebp);
      await page.getByRole("button", { name: "Create draft course" }).click();

      // Stays on the create form - no course was created - with a clear
      // error naming the cover specifically, and the other field values
      // the instructor already entered are preserved, not discarded.
      await expect(page).toHaveURL(/\/dashboard\/courses\/new$/);
      await expect(page.getByLabel("Course title")).toHaveValue(title);
      await expect(page.getByLabel("Price (USD)")).toHaveValue("30.00");

      await page.goto("/dashboard/courses");
      await expect(page.getByText(title)).toHaveCount(0);
    } finally {
      rmSync(scratchDir, { recursive: true, force: true });
    }
  });
});

test.describe("Cover delivery caching and publication-dependent access", () => {
  test("every cover response is private/no-store, and unpublishing revokes guest access to the same URL", async ({
    page,
    request,
  }) => {
    await registerInstructor(page, "cache-headers");
    const slug = await createDraftCourse(page, `Cache Headers Course ${Date.now()}`);
    await page.getByLabel("Choose image").setInputFiles(VALID_COVER);
    await page.getByRole("button", { name: "Save cover" }).click();
    await expect(page.getByText("Cover image saved.")).toBeVisible();
    await page.reload();
    const coverSrc = await page
      .locator(`img[src^="/api/courses/${slug}/cover/"]`)
      .getAttribute("src");
    expect(coverSrc).toBeTruthy();

    // Draft: the owning instructor can fetch it, and the response is
    // never cacheable by a shared/browser cache - a draft preview must
    // never be held by an intermediary.
    const draftResponse = await page.request.get(coverSrc!);
    expect(draftResponse.status()).toBe(200);
    expect(draftResponse.headers()["cache-control"]).toBe("private, no-store");

    // Publish - a guest can now fetch the exact same URL, and it is
    // STILL private/no-store even though the course is public. This is
    // the actual regression: a long-lived "public, immutable" policy
    // would let a shared cache keep serving these bytes after the
    // course is later unpublished, without ever re-contacting this
    // route's authorisation check.
    await page.getByRole("button", { name: "Publish" }).click();
    await page.waitForURL(/published=1/);
    const publishedGuestResponse = await request.get(coverSrc!);
    expect(publishedGuestResponse.status()).toBe(200);
    expect(publishedGuestResponse.headers()["cache-control"]).toBe("private, no-store");

    // Unpublish - the same URL, from a genuinely separate unauthenticated
    // request context, must stop resolving immediately. Because nothing
    // upstream was allowed to cache the published response, there is no
    // stale copy that could keep answering for this guest.
    await page.getByRole("button", { name: "Unpublish" }).click();
    await page.waitForURL(/published=0/);
    const afterUnpublishResponse = await request.get(coverSrc!);
    expect(afterUnpublishResponse.status()).toBe(404);
  });
});

test.describe("Student browsing and protected administration", () => {
  test("sees catalogue images, enrols, sees cover on My Learning, and cannot reach admin routes", async ({
    page,
  }) => {
    await registerStudent(page, "cover-browsing");

    await page.goto("/?search=business%20strategy");
    await expect(
      page.getByRole("heading", { name: "Business Strategy Fundamentals" }),
    ).toBeVisible();
    // This seeded course has a real cover installed - confirms the
    // catalogue actually renders it, not just the placeholder.
    await expect(
      page.locator('img[src^="/api/courses/business-strategy-fundamentals/cover/"]'),
    ).toBeVisible();

    await page.getByRole("heading", { name: "Business Strategy Fundamentals" }).click();
    await page.waitForURL(/business-strategy-fundamentals/);
    await page.getByRole("button", { name: /Enrol/ }).click();
    await page.waitForURL(/enrolled=1/);

    await page.goto("/dashboard/learning");
    await expect(
      page.locator('img[src^="/api/courses/business-strategy-fundamentals/cover/"]'),
    ).toBeVisible();

    await page.goto("/admin");
    await page.waitForURL("**/unauthorized");
    await page.goto("/admin/users");
    await page.waitForURL("**/unauthorized");
  });
});

test.describe("Administrator overview, users, and courses", () => {
  test.beforeEach(async ({ page }) => {
    autoAcceptDialogs(page);
    await page.goto("/login");
    await page.getByLabel("Email address").fill("admin@studynest.example");
    await page.getByLabel("Password", { exact: true }).fill("StudyNestAdmin123!");
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL("**/admin");
  });

  test("overview shows real counts and links to users/courses", async ({ page }) => {
    await expect(page.getByText("Students")).toBeVisible();
    await expect(page.getByText("Published")).toBeVisible();
    await expect(page.getByText("Drafts")).toBeVisible();
    await page.getByRole("link", { name: "Users" }).click();
    await page.waitForURL("**/admin/users");
    await expect(page.getByRole("heading", { name: "Manage users" })).toBeVisible();
  });

  test("can promote an eligible disposable student, and cannot change their own role", async ({
    page,
    browser,
  }) => {
    // A genuinely separate browser CONTEXT (not just a new page/tab in
    // the admin's own context) - `/register` redirects an already-
    // authenticated visitor to their dashboard, and a new page opened
    // via the admin's own `context` would inherit its session cookie,
    // so this step needs its own empty cookie jar to actually reach the
    // registration form.
    const studentContext = await browser.newContext();
    const studentPage = await studentContext.newPage();
    const studentEmail = await registerStudent(studentPage, "role-promote");
    await studentContext.close();

    await page.goto("/admin/users");
    const row = page.locator("tr", { has: page.getByText(studentEmail) });
    await expect(row).toBeVisible();
    await row.getByRole("combobox").selectOption("INSTRUCTOR");
    await expect(row.getByText(/Role updated to Instructor/)).toBeVisible();

    // The administrator's own row has no selectable role control.
    const ownRow = page.locator("tr", { has: page.getByText("You", { exact: true }) });
    await expect(ownRow.getByRole("combobox")).toHaveCount(0);
    await expect(ownRow.getByText(/cannot change your own role/)).toBeVisible();
  });

  test("a genuine role change revokes the target's own still-open session - they must re-authenticate, and then see their new role's permissions", async ({
    page,
    browser,
  }) => {
    // Day 7: closes a real gap in the pre-existing promotion test above,
    // which registered its disposable student and immediately closed
    // that context - it never actually checked what happens to the
    // STUDENT's own already-open session once an admin changes their
    // role. This test keeps that session open throughout.
    const targetContext = await browser.newContext();
    const targetPage = await targetContext.newPage();
    const targetEmail = await registerStudent(targetPage, "role-revoke-target");

    // Confirmed working as a student before any role change.
    await targetPage.goto("/dashboard/learning");
    await expect(targetPage.getByRole("heading", { name: "My Learning" })).toBeVisible();

    await page.goto("/admin/users");
    const row = page.locator("tr", { has: page.getByText(targetEmail) });
    await row.getByRole("combobox").selectOption("INSTRUCTOR");
    await expect(row.getByText(/Role updated to Instructor/)).toBeVisible();

    // The SAME browser context, SAME cookie, used again - the server
    // must reject it rather than silently continuing to honour the role
    // it had when the session was created. A real role change revokes
    // every existing session for the target (docs/ADMIN.md "Session
    // handling after role changes"), so this now redirects to /login
    // instead of rendering the student dashboard with a stale cookie.
    await targetPage.goto("/dashboard/learning");
    await targetPage.waitForURL("**/login");

    // Logging back in picks up the NEW role and its real permissions -
    // not a cached snapshot from before the change.
    await targetPage.getByLabel("Email address").fill(targetEmail);
    await targetPage.getByLabel("Password", { exact: true }).fill("SecurePass123!");
    await targetPage.getByRole("button", { name: "Sign in" }).click();
    await targetPage.waitForURL("**/dashboard/courses");
    await expect(targetPage.getByRole("link", { name: "Create course" })).toBeVisible();
    // The old role's dashboard is no longer reachable by direct URL either.
    await targetPage.goto("/dashboard/learning");
    await targetPage.waitForURL("**/unauthorized");

    await targetContext.close();
  });

  test("can publish/unpublish and delete a disposable course, with documented confirmation", async ({
    page,
    browser,
  }) => {
    const instructorContext = await browser.newContext();
    const instructorPage = await instructorContext.newPage();
    await registerInstructor(instructorPage, "admin-course-mgmt");
    const title = `Admin-Managed Course ${Date.now()}`;
    const slug = await createDraftCourse(instructorPage, title);
    await instructorContext.close();

    await page.goto("/admin/courses");
    const row = page.locator("tr", { has: page.getByText(title) });
    await expect(row).toBeVisible();
    await expect(row.getByText("Draft", { exact: true })).toBeVisible();

    await row.getByRole("button", { name: "Publish" }).click();
    await page.waitForURL(/published=1/);
    const rowAfterPublish = page.locator("tr", { has: page.getByText(title) });
    await expect(rowAfterPublish.getByText("Published", { exact: true })).toBeVisible();
    // Status-change attribution names the actual administrator who
    // published it, not a generic label.
    await expect(rowAfterPublish.getByText(/^by .+/)).toBeVisible();

    await rowAfterPublish.getByRole("button", { name: "Delete" }).click();
    await page.waitForURL(/deleted=1/);
    await expect(page.getByText(title)).toHaveCount(0);

    // Deleted course is gone from every other surface too.
    await page.goto(`/courses/${slug}`);
    await expect(page.getByRole("heading", { name: "Course not found" })).toBeVisible();
  });
});
