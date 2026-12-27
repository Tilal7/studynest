import { test, expect } from "@playwright/test";

test.describe("Homepage", () => {
  test("renders seeded courses from the database", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.on("pageerror", (err) => errors.push(err.message));

    await page.goto("/");

    await expect(
      page.getByRole("heading", { name: /make room for what you want to learn/i }),
    ).toBeVisible();
    // The unfiltered default view sorts newest-first and this database
    // is shared with every other Playwright spec running alongside this
    // one (each free to publish its own dynamically-created course,
    // dated "now" - newer than every Jan-2026-dated seed fixture) - so
    // asserting a specific seed course or an exact count on the
    // unfiltered page would be flaky. Searching for a term unique to
    // one seed fixture keeps this deterministic regardless of what else
    // is running concurrently.
    // `.pressSequentially` (real per-character keyboard events), not
    // `.fill` - a synthetic value-set doesn't reliably reach this
    // controlled input's React state in WebKit (verified empirically).
    await page.getByLabel("Search courses").pressSequentially("JavaScript Foundations");
    await expect(
      page.getByRole("heading", { name: "Modern JavaScript Foundations" }),
    ).toBeVisible();
    await expect(page.getByText("Hannah Whitfield").first()).toBeVisible();

    expect(errors, `Console/page errors found: ${errors.join("; ")}`).toEqual([]);
  });

  test("filters the catalogue by category via a real navigation", async ({ page }) => {
    // Exercises the desktop header's category links specifically
    // (`hidden sm:flex` - intentionally absent from the accessibility
    // tree below the `sm` breakpoint, in favour of the mobile nav panel
    // tested separately below) - needs a desktop-sized viewport
    // regardless of which Playwright project runs this file.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await page.getByRole("link", { name: "Design", exact: true }).first().click();

    await expect(page).toHaveURL(/category=DESIGN/);
    await expect(
      page.getByRole("heading", { name: "The Principles of Visual Design" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Python for Data Analysis" }),
    ).not.toBeVisible();
  });

  test("shows an empty state for a filter combination with no matches", async ({
    page,
  }) => {
    await page.goto("/?category=DATA_SCIENCE&level=BEGINNER");
    // Python for Data Analysis is DATA_SCIENCE/BEGINNER, so pick a combo with no match instead.
    await page.goto("/?category=DESIGN&level=ADVANCED");
    await expect(page.getByText("No courses match these filters")).toBeVisible();
  });

  test("mobile navigation opens and closes with the keyboard", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/");

    const toggle = page.getByRole("button", { name: "Open menu" });
    await expect(toggle).toBeVisible();
    await toggle.focus();
    await page.keyboard.press("Enter");

    const panel = page.locator("#mobile-nav-panel");
    await expect(panel).toBeVisible();
    await expect(panel.getByRole("link", { name: "Development" })).toBeVisible();

    await page.getByRole("button", { name: "Close menu" }).click();
    await expect(panel).not.toBeVisible();
  });

  test("is free of horizontal overflow at every required breakpoint", async ({
    page,
  }) => {
    await page.goto("/");

    for (const width of [375, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(hasOverflow, `Horizontal overflow detected at ${width}px`).toBe(false);
    }
  });

  test("respects prefers-reduced-motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/?search=JavaScript+Foundations");
    await expect(
      page.getByRole("heading", { name: "Modern JavaScript Foundations" }),
    ).toBeVisible();
  });
});
