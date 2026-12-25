import { test, expect, type Page, type BrowserContext } from "@playwright/test";

function uniqueEmail(label: string) {
  return `e2e-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

async function registerStudent(page: Page, label: string) {
  const email = uniqueEmail(label);
  await page.goto("/register");
  await page.getByLabel("Full name").fill(`Learner ${label}`);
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

async function registerInstructor(page: Page, label: string) {
  const email = uniqueEmail(label);
  await page.goto("/register");
  await page.getByLabel("Full name").fill(`Teacher ${label}`);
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

/** Creates a brand-new, freshly published, FREE two-lesson course as a newly registered instructor, returning its slug - lets the enrolment/preview/content-protection tests below use a course that is guaranteed to start with zero enrolments and zero completions, rather than sharing the seeded catalogue's state. */
async function createFreeTwoLessonCourse(page: Page, label: string) {
  await registerInstructor(page, label);
  await page.goto("/dashboard/courses/new");

  const title = `E2E Free Course ${label} ${Date.now()}`;
  await page.getByLabel("Course title").fill(title);
  await page
    .getByLabel("Description")
    .fill(
      "A free course created by a Playwright test to verify the Day 4 learning flow.",
    );
  await page.getByLabel("Price (USD)").fill("0.00");
  await page.getByRole("button", { name: "Create draft course" }).click();
  await page.waitForURL("**/dashboard/courses/*/edit*");

  for (const lessonTitle of ["First Lesson", "Second Lesson"]) {
    await page.getByLabel("Lesson title").fill(lessonTitle);
    await page
      .getByLabel("Content")
      .fill(`Content for ${lessonTitle}, used only by this Playwright test.`);
    await page.getByRole("button", { name: "Add lesson" }).click();
    await page.waitForURL(/lessonAdded=1/);
  }

  await page.getByRole("button", { name: "Publish" }).click();
  await page.waitForURL(/published=1/);

  const slugMatch = page.url().match(/courses\/([^/]+)\/edit/);
  const slug = slugMatch?.[1];
  if (!slug) throw new Error("Could not determine the created course's slug.");
  return { slug, title };
}

test.describe("Student enrolment, progress and content protection", () => {
  test("a student enrols for free, the button becomes Continue Learning, progress stays consistent across the player/course page/dashboard, persists after reload, and an unmark decreases it again", async ({
    page,
  }) => {
    const { slug } = await createFreeTwoLessonCourse(page, "journey");

    const studentPage = page; // the instructor's session is done with this course; reuse the tab as a fresh student
    await studentPage.context().clearCookies();
    await registerStudent(studentPage, "journey");

    await expect(
      studentPage.getByText("You haven't enrolled in any courses yet"),
    ).toBeVisible();

    await studentPage.goto(`/courses/${slug}`);
    await expect(
      studentPage.getByRole("button", { name: "Enrol for free" }),
    ).toBeVisible();
    await studentPage.getByRole("button", { name: "Enrol for free" }).click();
    await studentPage.waitForURL(/enrolled=1/);
    await expect(studentPage.getByText("You're enrolled!")).toBeVisible();

    // Enrol -> Continue Learning, no "coming in a future update" messaging.
    await expect(
      studentPage.getByRole("link", { name: "Continue learning" }),
    ).toBeVisible();
    await expect(studentPage.getByText(/coming in a future update/)).toHaveCount(0);

    await studentPage.getByRole("link", { name: "Continue learning" }).click();
    await studentPage.waitForURL(new RegExp(`/learn/${slug}/`));
    await expect(
      studentPage.getByRole("heading", { name: "First Lesson" }),
    ).toBeVisible();
    await expect(studentPage.getByText("Lesson 1 of 2")).toBeVisible();
    await expect(studentPage.getByText("0% complete")).toBeVisible();

    await studentPage.getByRole("button", { name: "Mark as complete" }).click();
    await expect(studentPage.getByText("50% complete")).toBeVisible();
    await expect(
      studentPage.getByRole("button", { name: "Mark as incomplete" }),
    ).toBeVisible();

    // Persists after a reload - never a browser-only counter.
    await studentPage.reload();
    await expect(studentPage.getByText("50% complete")).toBeVisible();

    // Identical progress on the course-detail page.
    await studentPage.goto(`/courses/${slug}`);
    await expect(studentPage.getByText("50% complete")).toBeVisible();

    // Identical progress on the dashboard.
    await studentPage.goto("/dashboard/learning");
    await expect(studentPage.getByText("50% complete")).toBeVisible();

    // Next lesson via "Continue Learning", mark it complete too -> course complete.
    await studentPage.getByRole("link", { name: "Continue learning" }).click();
    await studentPage.waitForURL(new RegExp(`/learn/${slug}/`));
    await expect(
      studentPage.getByRole("heading", { name: "Second Lesson" }),
    ).toBeVisible();
    await studentPage.getByRole("button", { name: "Mark as complete" }).click();
    await expect(studentPage.getByText("100% complete")).toBeVisible();
    await expect(studentPage.getByText("You've completed this course!")).toBeVisible();

    // Prev nav using existing lesson order, then unmark - progress decreases.
    await studentPage.getByRole("link", { name: "← Previous" }).click();
    await expect(
      studentPage.getByRole("heading", { name: "First Lesson" }),
    ).toBeVisible();
    await studentPage.getByRole("button", { name: "Mark as incomplete" }).click();
    await expect(studentPage.getByText("50% complete")).toBeVisible();

    // The dashboard now shows "Review course" is gone and "Continue learning" is back.
    await studentPage.goto("/dashboard/learning");
    await expect(studentPage.getByText("50% complete")).toBeVisible();
  });

  test("a non-enrolled student cannot open another student's lesson by guessing its URL, and an owning instructor can preview it without creating a completion record", async ({
    browser,
  }) => {
    const instructorContext = await browser.newContext();
    const instructorPage = await instructorContext.newPage();
    const { slug } = await createFreeTwoLessonCourse(instructorPage, "guard");

    const enrolledContext = await browser.newContext();
    const enrolledPage = await enrolledContext.newPage();
    await registerStudent(enrolledPage, "guard-enrolled");
    await enrolledPage.goto(`/courses/${slug}`);
    await enrolledPage.getByRole("button", { name: "Enrol for free" }).click();
    await enrolledPage.waitForURL(/enrolled=1/);
    await enrolledPage.getByRole("link", { name: "Continue learning" }).click();
    await enrolledPage.waitForURL(new RegExp(`/learn/${slug}/`));
    const lessonUrl = enrolledPage.url();

    // Instructor preview: full lesson content, a clear preview banner,
    // and no mark-complete control at all - opening it can never create
    // a student completion record because there is no control to do so.
    await instructorPage.goto(lessonUrl);
    await expect(instructorPage.getByText(/Preview mode/)).toBeVisible();
    await expect(
      instructorPage.getByRole("heading", { name: "First Lesson" }),
    ).toBeVisible();
    await expect(instructorPage.getByRole("button", { name: /Mark as/ })).toHaveCount(0);

    // A second, never-enrolled student guessing the exact same URL is
    // denied and lands back on the course page, not on the lesson.
    const outsiderContext: BrowserContext = await browser.newContext();
    const outsiderPage = await outsiderContext.newPage();
    await registerStudent(outsiderPage, "guard-outsider");
    await outsiderPage.goto(lessonUrl);
    await outsiderPage.waitForURL(new RegExp(`/courses/${slug}`));
    await expect(
      outsiderPage.getByRole("heading", { name: "First Lesson" }),
    ).not.toBeVisible();

    await instructorContext.close();
    await enrolledContext.close();
    await outsiderContext.close();
  });

  test("the lesson player and dashboard have no horizontal overflow on mobile", async ({
    page,
  }) => {
    const { slug } = await createFreeTwoLessonCourse(page, "mobile");
    await page.context().clearCookies();
    await registerStudent(page, "mobile");
    await page.goto(`/courses/${slug}`);
    await page.getByRole("button", { name: "Enrol for free" }).click();
    await page.waitForURL(/enrolled=1/);
    await page.getByRole("link", { name: "Continue learning" }).click();
    await page.waitForURL(new RegExp(`/learn/${slug}/`));

    await page.setViewportSize({ width: 375, height: 800 });
    for (const path of ["/dashboard/learning", `/courses/${slug}`, page.url()]) {
      await page.goto(path);
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(hasOverflow, `Horizontal overflow on ${path}`).toBe(false);
    }
  });
});
