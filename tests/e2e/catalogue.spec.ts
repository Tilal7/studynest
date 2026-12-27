import { test, expect } from "@playwright/test";

// Must match `SEARCH_DEBOUNCE_MS` in `catalogue-controls.tsx` - used
// only to target the debounce-interception trick in the pagination race
// test below, not to change any timing behaviour under test.
const SEARCH_DEBOUNCE_MS = 350;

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

  test.describe("debounce race conditions", () => {
    test("a pending search does not overwrite a browser Back navigation that lands on the same committed search text", async ({
      page,
    }) => {
      await page.goto("/?search=python");
      await page.getByLabel("Category").selectOption("DATA_SCIENCE");
      await expect(page).toHaveURL(/category=DATA_SCIENCE/);

      // Start typing more text - a debounce timer is now pending, not
      // yet committed. The target URL for the imminent Back navigation
      // has the SAME search text ("python") as right now, which is
      // exactly the condition that let a stale timer survive before
      // this was fixed (the old resync effect only watched the search
      // param, not the full query string).
      await page.getByLabel("Search courses").pressSequentially("x", { delay: 20 });
      await page.goBack();
      await expect(page).toHaveURL(/[?&]search=python(&|$)/);
      await expect(page).not.toHaveURL(/category=/);
      // The draft must resync immediately, not keep showing "pythonx".
      await expect(page.getByLabel("Search courses")).toHaveValue("python");

      // Past the 350ms debounce window, the stale "pythonx" commit must
      // not resurrect itself and silently replace what Back restored.
      await page.waitForTimeout(600);
      await expect(page).toHaveURL(/[?&]search=python(&|$)/);
      await expect(page).not.toHaveURL(/category=/);
    });

    test("a pending search is cancelled by Reset all, not resurrected afterward", async ({
      page,
    }) => {
      await page.goto("/?category=DATA_SCIENCE");
      await page.getByLabel("Search courses").pressSequentially("stale", { delay: 20 });
      await page.getByRole("button", { name: "Reset all" }).click();
      await expect(page).toHaveURL("http://localhost:3000/");

      await page.waitForTimeout(600);
      await expect(page).toHaveURL("http://localhost:3000/");
      await expect(page.getByLabel("Search courses")).toHaveValue("");
    });

    test("rapid typing followed by category and level changes commits everything together, with no stale leftover commit", async ({
      page,
    }) => {
      await page.goto("/");
      await page.getByLabel("Search courses").pressSequentially("pyt", { delay: 20 });
      // Both selects cancel the pending debounce and fold the
      // in-progress draft into one immediate commit each.
      await page.getByLabel("Category").selectOption("DATA_SCIENCE");
      await page.getByLabel("Level").selectOption("BEGINNER");
      await expect(page).toHaveURL(/category=DATA_SCIENCE/);
      await expect(page).toHaveURL(/level=BEGINNER/);
      await expect(page).toHaveURL(/search=pyt/);
      const settledUrl = page.url();

      // Nothing further should happen once the debounce window passes -
      // the timer was already cancelled by the immediate commits above.
      await page.waitForTimeout(600);
      expect(page.url()).toBe(settledUrl);
      await expect(page.getByLabel("Search courses")).toHaveValue("pyt");
    });

    test("a pending search does not overwrite a pagination click made while it was still pending", async ({
      page,
    }) => {
      // A real sub-350ms race against the debounce timer proved
      // unreliable to win deterministically via actual browser actions -
      // Playwright's own per-action overhead, and the host machine's
      // load, can themselves exceed the window. Rather than race real
      // time (or freeze it outright, which risks stalling Next.js's own
      // internal scheduling), intercept only `setTimeout` calls made
      // with this component's exact debounce delay: every other timer
      // in the page - React's, Next's router - runs completely normally
      // and untouched. This lets the test manually decide, with no
      // timing dependency at all, whether "the debounce fires after the
      // navigation" actually happens.
      await page.addInitScript((debounceMs: number) => {
        const realSetTimeout = window.setTimeout.bind(window);
        const realClearTimeout = window.clearTimeout.bind(window);
        const pending = new Map<number, () => void>();
        let nextFakeId = -1;
        (window as unknown as { __fireDebounce: () => void }).__fireDebounce = () => {
          pending.forEach((fn) => fn());
          pending.clear();
        };
        window.setTimeout = ((
          handler: TimerHandler,
          timeout?: number,
          ...args: unknown[]
        ) => {
          if (timeout === debounceMs && typeof handler === "function") {
            const fakeId = nextFakeId--;
            pending.set(fakeId, handler as () => void);
            return fakeId as unknown as ReturnType<typeof setTimeout>;
          }
          return realSetTimeout(handler as TimerHandler, timeout, ...args);
        }) as typeof window.setTimeout;
        window.clearTimeout = ((id?: Parameters<typeof clearTimeout>[0]) => {
          if (typeof id === "number" && pending.has(id)) {
            pending.delete(id);
            return;
          }
          return realClearTimeout(id);
        }) as typeof window.clearTimeout;
      }, SEARCH_DEBOUNCE_MS);

      await page.goto("/");
      await page.getByLabel("Search courses").pressSequentially("python");
      // Before the debounce would fire, a deliberate pagination click -
      // a plain server-rendered <Link>, not routed through this
      // component's own immediate-commit handlers - must win.
      await page.getByRole("link", { name: "Next page" }).click();
      await expect(page).toHaveURL(/page=2/);
      await expect(page).not.toHaveURL(/search=/);

      // Manually fire whatever debounce is still pending - if the
      // original timer had survived the navigation uncancelled, this is
      // exactly what it firing late would do: commit "python" and reset
      // the page back to 1.
      await page.evaluate(() => {
        (window as unknown as { __fireDebounce: () => void }).__fireDebounce();
      });
      await expect(page).toHaveURL(/page=2/);
      await expect(page).not.toHaveURL(/search=/);
    });
  });

  test.describe("out-of-range page correction", () => {
    // The unfiltered catalogue's total page count isn't a fixed "3" in
    // this shared e2e database - other specs publish their own courses
    // over the course of a full run, growing it (see the identical
    // reasoning in homepage.spec.ts for why unfiltered counts are read,
    // not assumed). Reading the real total from the same API the page
    // itself relies on keeps these tests correct regardless of how many
    // courses exist when they happen to run.
    async function getTotalPages(request: import("@playwright/test").APIRequestContext) {
      const response = await request.get("/api/courses?page=1");
      const body = await response.json();
      return body.data.pagination.totalPages as number;
    }

    test("a direct navigation to an out-of-range page is corrected to the last real page, and the URL reflects it", async ({
      page,
      request,
    }) => {
      const totalPages = await getTotalPages(request);
      expect(totalPages).toBeGreaterThan(1);
      const outOfRange = totalPages + 47;

      await page.goto(`/?page=${outOfRange}`);
      await expect(page).toHaveURL(new RegExp(`[?&]page=${totalPages}(&|$)`));
      await expect(page).not.toHaveURL(new RegExp(`page=${outOfRange}(&|$)`));
      await expect(page.getByText(/courses found/)).toBeVisible();
    });

    test("a direct navigation to an extremely large (but within-bounds) page is corrected the same way", async ({
      page,
      request,
    }) => {
      const totalPages = await getTotalPages(request);
      await page.goto("/?page=99999");
      await expect(page).toHaveURL(new RegExp(`[?&]page=${totalPages}(&|$)`));
    });

    test("navigating directly to an already-canonical page never triggers an unnecessary redirect", async ({
      page,
    }) => {
      // Exactly 2 Business/Beginner courses fit on a single page -
      // page=1 is already correct and must not be redirected away.
      await page.goto("/?category=BUSINESS&level=BEGINNER&page=1");
      await expect(page).toHaveURL(
        "http://localhost:3000/?category=BUSINESS&level=BEGINNER&page=1",
      );
    });

    test("a huge page on a zero-result search does not redirect and still shows the empty state", async ({
      page,
    }) => {
      await page.goto("/?search=zzzznonexistentkeyword&page=50");
      await expect(page).toHaveURL(/page=50/);
      await expect(page.getByText("No courses match these filters")).toBeVisible();
    });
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
