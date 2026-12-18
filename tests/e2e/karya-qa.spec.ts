import AxeBuilder from "@axe-core/playwright";
import { devices, expect, test, type Page } from "@playwright/test";

const BASE_TASK = {
  id: "task-qa-1",
  ownerId: "qa-user",
  parentTaskId: null,
  projectId: null,
  title: "Finalize Karya design review",
  description: "Verify accessibility and typography tokens",
  status: "TODO",
  priority: "HIGH",
  dueAt: new Date().toISOString(),
  scheduledStartAt: new Date().toISOString(),
  scheduledEndAt: new Date(Date.now() + 3600_000).toISOString(),
  completedAt: null,
  deletedAt: null,
  createdAt: "2026-12-17T08:00:00.000Z",
  updatedAt: "2026-12-17T08:00:00.000Z",
  version: 1,
};

async function installMockBackendRoutes(page: Page) {
  const tasks = [BASE_TASK];

  await page.route("**/api/ready", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: {
          status: "ready",
          service: "to-do-api",
          mode: "mock",
          checks: { modelFactory: "mock_ready" },
        },
        meta: { timestamp: new Date().toISOString() },
      }),
    });
  });

  await page.route("**/api/tasks/pending**", async (route) => {
    const active = tasks.filter((t) => t.status !== "COMPLETED" && t.deletedAt === null);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: active,
        meta: {
          timestamp: new Date().toISOString(),
          pagination: { nextCursor: null, totalCount: active.length, limit: 20 },
        },
      }),
    });
  });

  await page.route("**/api/tasks**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "GET") {
      const view = url.searchParams.get("view");
      const filtered =
        view === "trash"
          ? tasks.filter((t) => t.deletedAt !== null)
          : view === "completed"
            ? tasks.filter((t) => t.status === "COMPLETED" && t.deletedAt === null)
            : tasks.filter((t) => t.deletedAt === null);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: filtered,
          meta: {
            timestamp: new Date().toISOString(),
            pagination: { nextCursor: null, totalCount: filtered.length, limit: 50 },
          },
        }),
      });
      return;
    }

    if (req.method() === "POST") {
      const body = JSON.parse(req.postData() || "{}") as { title?: string; priority?: string };
      const created = {
        ...BASE_TASK,
        id: `task-qa-${tasks.length + 1}`,
        title: body.title ?? "Untitled",
        priority: body.priority ?? "MEDIUM",
      };
      tasks.unshift(created);
      await route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          data: created,
          meta: { timestamp: new Date().toISOString() },
        }),
      });
      return;
    }

    await route.continue();
  });

  await page.route("**/api/conversations**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [],
        meta: {
          timestamp: new Date().toISOString(),
          pagination: { nextCursor: null, totalCount: 0, limit: 20 },
        },
      }),
    });
  });

  await page.route("**/api/chat", async (route) => {
    const sse = [
      `data: ${JSON.stringify({ type: "start" })}\n\n`,
      `data: ${JSON.stringify({ type: "text-start", id: "t1" })}\n\n`,
      `data: ${JSON.stringify({ type: "text-delta", id: "t1", delta: "Planned your tasks cleanly in Karya." })}\n\n`,
      `data: ${JSON.stringify({ type: "text-end", id: "t1" })}\n\n`,
      `data: ${JSON.stringify({ type: "finish" })}\n\n`,
      "data: [DONE]\n\n",
    ].join("");

    await route.fulfill({
      status: 200,
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "x-conversation-id": "conv-e2e-1",
      },
      body: sse,
    });
  });
}

async function expectZeroA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations).toEqual([]);
}

test.describe("Phase 3F System Integration, Accessibility & Responsive QA", () => {
  test("serves /api/health with 200 OK from production Next.js server", async ({ request }) => {
    const res = await request.get("/api/health");
    expect(res.status()).toBe(200);
    const json = (await res.json()) as { data?: { status?: string } };
    expect(json.data?.status).toBe("ok");
  });

  test("Today, Settings, Timeline, Calendar, Sticky Wall, and Agentic modes pass WCAG 2.2 AA & keyboard workflows", async ({
    page,
  }) => {
    await installMockBackendRoutes(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    await page.goto("/");
    await expect(page.getByText("Finalize Karya design review").first()).toBeVisible();
    await expectZeroA11yViolations(page);

    // Create task via QuickCreateDialog and verify cache update
    await page.getByRole("button", { name: /^Add task$/i }).click();
    await page.getByLabel("New task title").fill("Playwright verified task");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Add task$/i })
      .click();
    await expect(page.getByText("Playwright verified task").first()).toBeVisible();

    // Verify OFF-by-default sensory toggles on /settings
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
    await expect(page.getByRole("switch", { name: /toggle ui sound effects/i })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expect(page.getByRole("switch", { name: /toggle haptic feedback/i })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    await expectZeroA11yViolations(page);

    // Verify Today, Timeline, Calendar & Sticky Wall pass WCAG 2.2 AA
    await page.goto("/today");
    await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible();
    await expectZeroA11yViolations(page);

    await page.goto("/timeline");
    await expect(page.getByRole("heading", { name: /timeline/i }).first()).toBeVisible();
    await expectZeroA11yViolations(page);

    await page.goto("/calendar");
    await expect(page.getByRole("button", { name: "Add Event" })).toBeVisible();
    await expectZeroA11yViolations(page);

    await page.goto("/sticky-wall");
    await expect(page.getByRole("heading", { name: "Sticky Wall", level: 1 })).toBeVisible();
    await expectZeroA11yViolations(page);

    // Verify Agentic mode + 8 specialist agents + streaming
    await page.getByRole("radio", { name: /agentic/i }).click();
    const composer = page.getByLabel(/message karya assistant/i);
    await expect(composer).toBeVisible();
    await expect(page.getByText("Task Agent")).toBeVisible();
    await expectZeroA11yViolations(page);

    await composer.fill("Summarize my focus");
    await page.getByRole("button", { name: /send message/i }).click();
    await expect(page.getByText("Planned your tasks cleanly in Karya.")).toBeVisible();

    // Open Command Bar via keyboard shortcut
    await page.keyboard.press("Control+k");
    await expect(page.getByPlaceholder(/jump to view, create task/i)).toBeVisible();
  });

  test("Responsive tablet (768px) and mobile (375px) layouts have zero horizontal overflow and pass WCAG 2.2 AA", async ({
    page,
  }) => {
    await installMockBackendRoutes(page);

    for (const viewport of [
      { width: 768, height: 1024 },
      { width: 375, height: 812 },
    ]) {
      await page.setViewportSize(viewport);
      await page.goto("/");
      await expect(page.getByText("Finalize Karya design review").first()).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow).toBe(false);
      await expectZeroA11yViolations(page);
    }
  });

  test("Reduced motion disables Three.js canvas while preserving usable UI", async ({ page }) => {
    await installMockBackendRoutes(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    await expect(page.getByText("Finalize Karya design review").first()).toBeVisible();
    await expect(page.locator("[data-karya-three-backdrop]")).toHaveCount(0);
  });

  test("Mobile emulation (iPhone 14 WebKit, Pixel 7 Chromium, 390px Firefox) passes WCAG 2.2 AA & touch dock", async ({
    browser,
    browserName,
  }) => {
    const contextOptions =
      browserName === "webkit"
        ? devices["iPhone 14"]
        : browserName === "chromium"
          ? devices["Pixel 7"]
          : { viewport: { width: 390, height: 844 } };
    const context = await browser.newContext(contextOptions);
    const page = await context.newPage();
    try {
      await installMockBackendRoutes(page);
      await page.goto("/");
      await expect(page.getByText("Finalize Karya design review").first()).toBeVisible();
      await expect(page.getByRole("button", { name: /toggle navigation menu/i })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow).toBe(false);
      await expectZeroA11yViolations(page);
    } finally {
      await context.close();
    }
  });
});
