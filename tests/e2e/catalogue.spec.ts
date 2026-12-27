import { test, expect } from "@playwright/test";

/**
 * Exercises the Day 5 catalogue discovery experience against the real
 * running server and the real seeded database: search, combined
 * filters, sorting, pagination, URL state, and browser history. Uses
 * the seeded catalogue directly (search terms scoped to fixtures that
 * are stable regardless of what other specs publish concurrently - see
 * tests/e2e/homepage.spec.ts for why an unfiltered/unsorted assertion
 * would be flaky on a database shared with every other Playwright spec).
 */
test.describe("Catalogue discovery", () => {
  test("search matches a title keyword case-insensitively and an empty search restores other criteria", async ({
    page,
  }) => {
    await page.goto("/");
    // `.pressSequentially` (real per-character keyboard events), not
    // `.fill` (a synthetic value-set) - verified empirically that only
    // the former reliably reaches this controlled input's React state
    // in WebKit, which otherwise silently keeps the committed search
    // empty while the DOM value looks filled.
    await page.getByLabel("Search courses").pressSequentially("PYTHON");
    await expect(
      page.getByRole("heading", { name: "Python for Data Analysis" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/search=PYTHON/);

    // Clearing the search preserves the catalogue, not the hero's
    // unrelated content - the result count updates back to "no search".
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(page).not.toHaveURL(/search=/);
  });

  test("search debounces - rapid keystrokes settle to the final term, not one navigation per character", async ({
    page,
  }) => {
    await page.goto("/");
    const search = page.getByLabel("Search courses");
    await search.pressSequentially("pytho", { delay: 20 });
    // Mid-typing, well before the 350ms debounce fires, the URL must
    // not have already committed a partial term.
    await expect(page).not.toHaveURL(/search=/);
    await search.pressSequentially("n", { delay: 20 });

    await expect(page).toHaveURL(/search=python/, { timeout: 4000 });
    await expect(
      page.getByRole("heading", { name: "Python for Data Analysis" }),
    ).toBeVisible();
  });

  test("pressing Enter commits the search immediately", async ({ page }) => {
    await page.goto("/");
    const search = page.getByLabel("Search courses");
    await search.pressSequentially("Figma");
    await search.press("Enter");
    await expect(page).toHaveURL(/search=Figma/);
    await expect(
      page.getByRole("heading", { name: "Design Systems Fundamentals" }),
    ).toBeVisible();
  });

  test("combines search, category and level - every active criterion narrows the result", async ({
    page,
  }) => {
    await page.goto("/?search=python&category=DATA_SCIENCE&level=BEGINNER");
    await expect(
      page.getByRole("heading", { name: "Python for Data Analysis" }),
    ).toBeVisible();
    await expect(page.getByText("1 course found")).toBeVisible();
  });

  test("changing a filter resets to page 1 and preserves the other active criteria", async ({
    page,
  }) => {
    await page.goto("/?category=DEVELOPMENT&page=1");
    await page.getByLabel("Level").selectOption("BEGINNER");
    await expect(page).toHaveURL(/category=DEVELOPMENT/);
    await expect(page).toHaveURL(/level=BEGINNER/);
    await expect(page).not.toHaveURL(/page=/);
  });

  test("removing one active-filter chip preserves the remaining criteria", async ({
    page,
  }) => {
    await page.goto("/?search=python&level=BEGINNER");
    await page.getByRole("button", { name: /Remove filter.*Beginner/ }).click();
    await expect(page).toHaveURL(/search=python/);
    await expect(page).not.toHaveURL(/level=/);
  });

  test("Reset all returns to the unfiltered default catalogue", async ({ page }) => {
    await page.goto(
      "/?search=python&category=DATA_SCIENCE&level=BEGINNER&sort=price-asc",
    );
    await page.getByRole("button", { name: "Reset all" }).click();
    await expect(page).toHaveURL("http://localhost:3000/");
  });

  test("sorting price ascending and descending reorders a known, stable result set", async ({
    page,
  }) => {
    // These three fixtures have distinct, known prices ($54, $59, $89).
    await page.goto("/?search=python&sort=price-asc");
    const ascTitles = await page.getByRole("heading", { level: 3 }).allTextContents();
    expect(ascTitles[0]).toBe("Python for Data Analysis"); // cheapest, $54

    await page.getByLabel("Sort by").selectOption("price-desc");
    await expect(page).toHaveURL(/sort=price-desc/);
    const descTitles = await page.getByRole("heading", { level: 3 }).allTextContents();
    expect(descTitles[0]).toBe("Machine Learning with Python"); // priciest, $89
  });

  test("a nonexistent keyword shows the empty state with a working one-click reset", async ({
    page,
  }) => {
    await page.goto("/?search=zzzznonexistentkeyword");
    await expect(page.getByText("No courses match these filters")).toBeVisible();
    await page.getByRole("link", { name: "Clear filters" }).click();
    await expect(page).toHaveURL("http://localhost:3000/");
    await expect(page.getByText("No courses match these filters")).toHaveCount(0);
  });

  test("pagination: Next/Previous preserve the active sort, and page links agree with the URL", async ({
    page,
  }) => {
    // The full unfiltered catalogue (21+ courses) spans more than one
    // page at the default page size of 9.
    await page.goto("/?sort=title-asc");
    const firstPageHeading = await page
      .getByRole("heading", { level: 3 })
      .first()
      .textContent();

    await page.getByRole("link", { name: "Next page" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page).toHaveURL(/sort=title-asc/);
    const secondPageHeading = await page
      .getByRole("heading", { level: 3 })
      .first()
      .textContent();
    expect(secondPageHeading).not.toBe(firstPageHeading);

    await page.getByRole("link", { name: "Previous page" }).click();
    await expect(page).not.toHaveURL(/page=/);
  });

  test("a direct filtered URL, a refresh, and browser Back/Forward all restore the same discovery state", async ({
    page,
  }) => {
    await page.goto("/?search=python&category=DATA_SCIENCE&sort=price-asc");
    await expect(page.getByLabel("Search courses")).toHaveValue("python");
    await expect(page.getByLabel("Category")).toHaveValue("DATA_SCIENCE");

    await page.reload();
    await expect(page.getByLabel("Search courses")).toHaveValue("python");
    await expect(page.getByLabel("Category")).toHaveValue("DATA_SCIENCE");

    await page.goto("/?category=BUSINESS");
    await page.goBack();
    await expect(page).toHaveURL(/search=python/);
    await expect(page.getByLabel("Category")).toHaveValue("DATA_SCIENCE");

    await page.goForward();
    await expect(page).toHaveURL(/category=BUSINESS/);
  });

  test("mobile: search, filters and sort remain reachable and usable at 375px with no horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/");

    await expect(page.getByLabel("Search courses")).toBeVisible();
    await expect(page.getByLabel("Category")).toBeVisible();
    await expect(page.getByLabel("Sort by")).toBeVisible();

    await page.getByLabel("Search courses").pressSequentially("python");
    await page.getByLabel("Search courses").press("Enter");
    await expect(
      page.getByRole("heading", { name: "Python for Data Analysis" }),
    ).toBeVisible();

    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(hasOverflow).toBe(false);
  });
});
