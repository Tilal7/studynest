import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { TEST_BASE_URL } from "./test-env";

/**
 * Exercises the actual Day 3 REST API over real HTTP, with real
 * cookies, against a real running server - not just the internal
 * service functions (those are covered separately by
 * tests/integration/course-ownership.test.ts,
 * tests/integration/course-visibility.test.ts, and
 * tests/integration/lesson-management.test.ts). Every account here is
 * freshly registered per test/describe block, never a shared seeded
 * account, so parallel runs never race over the same course record.
 */
function uniqueEmail(label: string) {
  return `api-${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
}

async function registerInstructor(page: Page, label: string) {
  const email = uniqueEmail(label);
  await page.goto("/register");
  await page.getByLabel("Full name").fill(`API Instructor ${label}`);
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

async function registerStudent(page: Page, label: string) {
  const email = uniqueEmail(label);
  await page.goto("/register");
  await page.getByLabel("Full name").fill(`API Student ${label}`);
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

const jsonHeaders = (origin: string | null) => ({
  "content-type": "application/json",
  ...(origin === null ? {} : { origin }),
});

test.describe.serial("Course API - full lifecycle and ownership", () => {
  let contextA: BrowserContext;
  let pageA: Page;
  let contextB: BrowserContext;
  let pageB: Page;
  let contextStudent: BrowserContext;
  let pageStudent: Page;
  let slug: string;
  let lessonId: string;
  let secondLessonId: string;

  test.beforeAll(async ({ browser }) => {
    contextA = await browser.newContext();
    pageA = await contextA.newPage();
    await registerInstructor(pageA, "a");

    contextB = await browser.newContext();
    pageB = await contextB.newPage();
    await registerInstructor(pageB, "b");

    contextStudent = await browser.newContext();
    pageStudent = await contextStudent.newPage();
    await registerStudent(pageStudent, "x");
  });

  test.afterAll(async () => {
    await contextA.close();
    await contextB.close();
    await contextStudent.close();
  });

  test("an unauthenticated POST is rejected with 401 and the documented error envelope", async ({
    request,
  }) => {
    const response = await request.post("/api/courses", {
      headers: jsonHeaders(TEST_BASE_URL),
      data: {
        title: "Should Never Be Created",
        description: "This request carries no session cookie at all.",
        category: "DEVELOPMENT",
        level: "BEGINNER",
        priceCents: 1000,
      },
    });
    expect(response.status()).toBe(401);
    const body = await response.json();
    expect(body).toMatchObject({ success: false, error: { code: "UNAUTHENTICATED" } });
  });

  test("a student's POST is rejected with 403", async () => {
    const response = await pageStudent.request.post("/api/courses", {
      headers: jsonHeaders(TEST_BASE_URL),
      data: {
        title: "Student Should Not Create This",
        description: "Students cannot create or manage courses in this platform.",
        category: "DEVELOPMENT",
        level: "BEGINNER",
        priceCents: 1000,
      },
    });
    expect(response.status()).toBe(403);
    const body = await response.json();
    expect(body.error.code).toBe("FORBIDDEN");
  });

  test("a request with no Origin header is rejected with 403, not treated as same-origin", async () => {
    const response = await pageA.request.post("/api/courses", {
      headers: jsonHeaders(null),
      data: {
        title: "Missing Origin Should Fail",
        description: "This request deliberately omits the Origin header entirely.",
        category: "DEVELOPMENT",
        level: "BEGINNER",
        priceCents: 1000,
      },
    });
    expect(response.status()).toBe(403);
  });

  test("a request with a mismatched Origin header is rejected with 403", async () => {
    const response = await pageA.request.post("/api/courses", {
      headers: jsonHeaders("https://attacker.example.com"),
      data: {
        title: "Cross-Origin Should Fail",
        description: "This request pretends to originate from a different site entirely.",
        category: "DEVELOPMENT",
        level: "BEGINNER",
        priceCents: 1000,
      },
    });
    expect(response.status()).toBe(403);
  });

  test("instructor A creates a valid draft course - 201 with the created DTO", async () => {
    const response = await pageA.request.post("/api/courses", {
      headers: jsonHeaders(TEST_BASE_URL),
      data: {
        title: "API Lifecycle Test Course",
        description: "A course created purely to exercise the REST API end to end.",
        category: "DEVELOPMENT",
        level: "INTERMEDIATE",
        priceCents: 2500,
      },
    });
    expect(response.status()).toBe(201);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data.status).toBe("DRAFT");
    slug = body.data.slug;
  });

  test("a request with an unexpected privileged field is rejected with 400 VALIDATION_ERROR, not silently stripped", async () => {
    const response = await pageA.request.post("/api/courses", {
      headers: jsonHeaders(TEST_BASE_URL),
      data: {
        title: "Forged Owner Attempt",
        description: "This request tries to forge an instructorId field directly.",
        category: "DEVELOPMENT",
        level: "BEGINNER",
        priceCents: 1000,
        instructorId: "someone-elses-id",
      },
    });
    expect(response.status()).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("VALIDATION_ERROR");
  });

  test("malformed JSON is rejected with 400, not a 500 or a leaked parser error", async () => {
    // Passed as a Buffer, not a string: Playwright JSON-encodes a plain
    // string `data` value as a quoted JSON string literal (still valid
    // JSON), which would defeat the point of this test. A Buffer is
    // sent as the literal raw bytes on the wire - genuinely malformed.
    const response = await pageA.request.post("/api/courses", {
      headers: jsonHeaders(TEST_BASE_URL),
      data: Buffer.from("{ this is not valid json"),
    });
    expect(response.status()).toBe(400);
    const body = await response.json();
    expect(body.error.code).toBe("INVALID_REQUEST");
  });

  test("a non-JSON content type is rejected with 415 UNSUPPORTED_MEDIA_TYPE", async () => {
    // Day 7: the generic JSON body reader now distinguishes "wrong
    // Content-Type" (415, a media-type problem) from "right Content-Type
    // but malformed/oversized body" (400/413) - see docs/API.md.
    const response = await pageA.request.post("/api/courses", {
      headers: { "content-type": "text/plain", origin: TEST_BASE_URL },
      data: "title=whatever",
    });
    expect(response.status()).toBe(415);
    const body = await response.json();
    expect(body.error.code).toBe("UNSUPPORTED_MEDIA_TYPE");
  });

  test("a JSON body over the 100,000-byte ceiling is rejected with 413, not buffered and validated", async () => {
    // The body is well-formed JSON and would otherwise fail Zod
    // validation (description far exceeds its own field limit) - the
    // point is that the SIZE ceiling rejects it first, via the actual
    // streaming byte count, not Content-Length alone (a correct
    // Content-Length is sent here deliberately, since the goal is
    // proving the ceiling itself works, not testing a lied-about header).
    const response = await pageA.request.post("/api/courses", {
      headers: jsonHeaders(TEST_BASE_URL),
      data: {
        title: "Oversized Body Course",
        description: "x".repeat(150_000),
        category: "DEVELOPMENT",
        level: "BEGINNER",
        priceCents: 1000,
      },
    });
    expect(response.status()).toBe(413);
    const body = await response.json();
    expect(body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  test("the owner can read their own draft - 200", async () => {
    const response = await pageA.request.get(`/api/courses/${slug}`);
    expect(response.status()).toBe(200);
  });

  test("a guest cannot read the draft - 404, concealed", async ({ request }) => {
    const response = await request.get(`/api/courses/${slug}`);
    expect(response.status()).toBe(404);
    const body = await response.json();
    expect(body.error.code).toBe("COURSE_NOT_FOUND");
  });

  test("instructor B cannot read instructor A's draft - 404, concealed", async () => {
    const response = await pageB.request.get(`/api/courses/${slug}`);
    expect(response.status()).toBe(404);
  });

  test("instructor B cannot update instructor A's draft - 404, concealed", async () => {
    const response = await pageB.request.patch(`/api/courses/${slug}`, {
      headers: jsonHeaders(TEST_BASE_URL),
      data: { title: "Hijacked By B" },
    });
    expect(response.status()).toBe(404);
  });

  test("the owner updates the course - 200, field preserved", async () => {
    const response = await pageA.request.patch(`/api/courses/${slug}`, {
      headers: jsonHeaders(TEST_BASE_URL),
      data: { title: "API Lifecycle Test Course (Updated)" },
    });
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.data.title).toBe("API Lifecycle Test Course (Updated)");
    expect(body.data.priceCents).toBe(2500);
  });

  test("an empty update body is rejected with 400", async () => {
    const response = await pageA.request.patch(`/api/courses/${slug}`, {
      headers: jsonHeaders(TEST_BASE_URL),
      data: {},
    });
    expect(response.status()).toBe(400);
  });

  test("the owner adds two lessons - 201 each, sequential positions", async () => {
    const first = await pageA.request.post(`/api/courses/${slug}/lessons`, {
      headers: jsonHeaders(TEST_BASE_URL),
      data: { title: "First Lesson", content: "Content for the very first lesson here." },
    });
    expect(first.status()).toBe(201);
    lessonId = (await first.json()).data.id;

    const second = await pageA.request.post(`/api/courses/${slug}/lessons`, {
      headers: jsonHeaders(TEST_BASE_URL),
      data: {
        title: "Second Lesson",
        content: "Content for the second lesson added here.",
      },
    });
    expect(second.status()).toBe(201);
    secondLessonId = (await second.json()).data.id;
    expect((await second.json()).data.position).toBe(2);
  });

  test("a guest sees lesson titles only - no content field present at all", async ({
    request,
  }) => {
    await pageA.request.patch(`/api/courses/${slug}/publication`, {
      headers: jsonHeaders(TEST_BASE_URL),
      data: { action: "PUBLISH" },
    });

    const response = await request.get(`/api/courses/${slug}/lessons`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.data.lessons).toHaveLength(2);
    expect(body.data.lessons[0]).not.toHaveProperty("content");
    expect(body.data.lessons[0]).not.toHaveProperty("videoUrl");
    expect(body.data.lessons[0]).toHaveProperty("title");
  });

  test("the owner sees full lesson content", async () => {
    const response = await pageA.request.get(`/api/courses/${slug}/lessons`);
    const body = await response.json();
    expect(body.data.lessons[0]).toHaveProperty("content");
  });

  test("reordering with a foreign-course lesson id is rejected with 400, and existing order is untouched", async () => {
    const response = await pageA.request.patch(`/api/courses/${slug}/lessons/reorder`, {
      headers: jsonHeaders(TEST_BASE_URL),
      data: { lessonIds: [secondLessonId, "not-a-real-lesson-id-from-anywhere"] },
    });
    expect(response.status()).toBe(400);

    const check = await pageA.request.get(`/api/courses/${slug}/lessons`);
    const body = await check.json();
    expect(body.data.lessons.map((l: { id: string }) => l.id)).toEqual([
      lessonId,
      secondLessonId,
    ]);
  });

  test("a valid reorder swaps the two lessons - 200, persisted", async () => {
    const response = await pageA.request.patch(`/api/courses/${slug}/lessons/reorder`, {
      headers: jsonHeaders(TEST_BASE_URL),
      data: { lessonIds: [secondLessonId, lessonId] },
    });
    expect(response.status()).toBe(200);

    const check = await pageA.request.get(`/api/courses/${slug}/lessons`);
    const body = await check.json();
    expect(body.data.lessons.map((l: { id: string }) => l.id)).toEqual([
      secondLessonId,
      lessonId,
    ]);
  });

  test("instructor B cannot delete or reorder lessons in instructor A's now-published course - 403 (existence is public)", async () => {
    const deleteResponse = await pageB.request.delete(
      `/api/courses/${slug}/lessons/${lessonId}`,
      { headers: jsonHeaders(TEST_BASE_URL) },
    );
    expect(deleteResponse.status()).toBe(403);

    const reorderResponse = await pageB.request.patch(
      `/api/courses/${slug}/lessons/reorder`,
      {
        headers: jsonHeaders(TEST_BASE_URL),
        data: { lessonIds: [lessonId, secondLessonId] },
      },
    );
    expect(reorderResponse.status()).toBe(403);
  });

  test("the owner deletes a lesson - 200, lesson count drops", async () => {
    const response = await pageA.request.delete(
      `/api/courses/${slug}/lessons/${lessonId}`,
      {
        headers: jsonHeaders(TEST_BASE_URL),
      },
    );
    expect(response.status()).toBe(200);

    const check = await pageA.request.get(`/api/courses/${slug}/lessons`);
    expect((await check.json()).data.lessons).toHaveLength(1);
  });

  test("the owner unpublishes, and the course disappears from the public catalogue immediately", async () => {
    await pageA.request.patch(`/api/courses/${slug}/publication`, {
      headers: jsonHeaders(TEST_BASE_URL),
      data: { action: "UNPUBLISH" },
    });

    const catalogue = await pageA.request.get("/api/courses");
    const body = await catalogue.json();
    expect(body.data.courses.some((c: { slug: string }) => c.slug === slug)).toBe(false);
  });

  test("instructor A's own-courses list includes the course with its draft status", async () => {
    const response = await pageA.request.get("/api/instructor/courses");
    expect(response.status()).toBe(200);
    const body = await response.json();
    const course = body.data.courses.find((c: { slug: string }) => c.slug === slug);
    expect(course).toBeDefined();
    expect(course.status).toBe("DRAFT");
  });

  test("instructor B's own-courses list does not include instructor A's course", async () => {
    const response = await pageB.request.get("/api/instructor/courses");
    const body = await response.json();
    expect(body.data.courses.some((c: { slug: string }) => c.slug === slug)).toBe(false);
  });

  test("a non-admin cannot reach the admin course listing - 403", async () => {
    const response = await pageA.request.get("/api/admin/courses");
    expect(response.status()).toBe(403);
  });

  test("the owner deletes the course - 200, and it is gone (404) afterward", async () => {
    const response = await pageA.request.delete(`/api/courses/${slug}`, {
      headers: jsonHeaders(TEST_BASE_URL),
    });
    expect(response.status()).toBe(200);

    const check = await pageA.request.get(`/api/courses/${slug}`);
    expect(check.status()).toBe(404);
  });
});
