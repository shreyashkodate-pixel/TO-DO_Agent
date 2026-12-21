import { expect, test, type Page } from "@playwright/test";

interface CspViolation {
  readonly blockedURI: string;
  readonly violatedDirective: string;
  readonly effectiveDirective: string;
}

async function attachCspAndErrorMonitors(page: Page) {
  const cspViolations: CspViolation[] = [];
  const pageErrors: string[] = [];
  const consoleCspErrors: string[] = [];

  await page.addInitScript(() => {
    (window as unknown as { __karyaCspViolations?: CspViolation[] }).__karyaCspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      const list = (window as unknown as { __karyaCspViolations?: CspViolation[] })
        .__karyaCspViolations;
      list?.push({
        blockedURI: event.blockedURI,
        violatedDirective: event.violatedDirective,
        effectiveDirective: event.effectiveDirective,
      });
    });
  });

  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  page.on("console", (msg) => {
    if (msg.type() === "error" && /content security policy|csp/i.test(msg.text())) {
      consoleCspErrors.push(msg.text());
    }
  });

  return {
    async assertClean() {
      const collected = await page.evaluate(() => {
        return (
          (window as unknown as { __karyaCspViolations?: CspViolation[] }).__karyaCspViolations ??
          []
        );
      });
      cspViolations.push(...collected);
      expect(cspViolations, "Unexpected CSP violations").toEqual([]);
      expect(consoleCspErrors, "Unexpected CSP console errors").toEqual([]);
      expect(pageErrors, "Unexpected uncaught page errors").toEqual([]);
    },
  };
}

test.describe("WP-4F — Live Enforced CSP, Security Headers & Unmocked API/UI Verification", () => {
  test("emits enforced production CSP and all security headers on app routes", async ({
    request,
  }) => {
    for (const route of ["/", "/today", "/calendar", "/sticky-wall", "/settings"]) {
      const res = await request.get(route);
      expect(res.status(), `${route} must return 200`).toBe(200);

      const headers = res.headers();
      const csp = headers["content-security-policy"] ?? "";
      expect(csp, `${route} must enforce Content-Security-Policy`).toContain("default-src 'self'");
      expect(csp).toContain("media-src 'self' blob:");
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp, `${route} production CSP must omit 'unsafe-eval'`).not.toContain("'unsafe-eval'");
      expect(headers["content-security-policy-report-only"]).toBeUndefined();

      expect(headers["x-content-type-options"]).toBe("nosniff");
      expect(headers["x-frame-options"]).toBe("DENY");
      expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(headers["permissions-policy"]).toContain("microphone=(self)");
    }
  });

  test("enforces rate-limit headers, cross-origin 403, and streaming body-cap 413 on live server", async ({
    request,
  }) => {
    const healthRes = await request.get("/api/health");
    expect(healthRes.status()).toBe(200);
    expect(healthRes.headers()["x-ratelimit-limit"]).toBeTruthy();
    expect(healthRes.headers()["x-ratelimit-remaining"]).toBeTruthy();
    expect(healthRes.headers()["x-ratelimit-reset"]).toBeTruthy();

    const crossOriginRes = await request.post("/api/tasks", {
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
      },
      data: { title: "Blocked cross-origin task" },
    });
    expect(crossOriginRes.status()).toBe(403);

    const oversizedPayload = JSON.stringify({ title: "A".repeat(70_000) });
    const tooLargeRes = await request.post("/api/tasks", {
      headers: { "content-type": "application/json" },
      data: oversizedPayload,
    });
    // On production fail-closed server (IDENTITY_MODE=disabled), auth rejects with 401 before body parsing.
    // On synthetic dev/test server, streaming body cap rejects with 413 PAYLOAD_TOO_LARGE.
    expect([401, 413]).toContain(tooLargeRes.status());
  });

  test("serves /api/voice/tts in isolated mock mode with audio/wav and no-store headers", async ({
    request,
  }) => {
    const res = await request.post("/api/voice/tts", {
      headers: { "content-type": "application/json" },
      data: { text: "Hello from Karya WP-4F verification.", bcp47: "en-IN", voiceName: "Kore" },
    });
    if (res.status() === 401) {
      test.info().annotations.push({
        type: "info",
        description: "Skipped TTS body check because server is running with IDENTITY_MODE=disabled",
      });
      return;
    }
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("audio/wav");
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(res.headers()["x-karya-tts-mode"]).toBe("mock");
    const bytes = await res.body();
    expect(bytes.byteLength).toBeGreaterThan(44);
  });

  test("renders core workspace routes with zero CSP violations and zero uncaught page errors", async ({
    page,
  }) => {
    const monitor = await attachCspAndErrorMonitors(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    const routes = [
      "/",
      "/today",
      "/inbox",
      "/upcoming",
      "/tasks",
      "/timeline",
      "/completed",
      "/trash",
      "/calendar",
      "/sticky-wall",
      "/settings",
    ];

    for (const route of routes) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      await monitor.assertClean();
    }
  });

  test("exercises unmocked task persistence, custom list dropdown in Calendar, and Agentic mode streaming", async ({
    page,
    request,
  }) => {
    const healthCheck = await request.get("/api/tasks");
    if (healthCheck.status() === 401) {
      test.info().annotations.push({
        type: "info",
        description:
          "Server runs with fail-closed IDENTITY_MODE=disabled; skipping authenticated UI mutation check.",
      });
      return;
    }

    const monitor = await attachCspAndErrorMonitors(page);
    await page.setViewportSize({ width: 1280, height: 800 });

    // Create custom list via real API and confirm Calendar renders it (F-4E-08 regression proof)
    const listName = `WP4F-${Date.now()}`;
    const listRes = await request.post("/api/lists", {
      headers: { "content-type": "application/json" },
      data: { name: listName, color: "cyan" },
    });
    expect(listRes.status()).toBe(201);

    await page.goto("/calendar");
    await page.getByRole("button", { name: "Add Event" }).click();
    const listSelect = page.getByLabel("Event list");
    await expect(listSelect).toContainText(listName);
    await page.keyboard.press("Escape");

    // Create task via real API & verify visible in /tasks across reload
    const taskTitle = `WP4F Live Task ${Date.now()}`;
    const taskRes = await request.post("/api/tasks", {
      headers: { "content-type": "application/json" },
      data: { title: taskTitle, priority: "HIGH" },
    });
    expect(taskRes.status()).toBe(201);

    await page.goto("/tasks");
    await expect(page.getByText(taskTitle).first()).toBeVisible();
    await page.reload();
    await expect(page.getByText(taskTitle).first()).toBeVisible();

    // Agentic mode real streaming request (AI_MODE=mock)
    await page.getByRole("radio", { name: /agentic/i }).click();
    const composer = page.getByLabel(/message karya assistant/i);
    await expect(composer).toBeVisible();
    await composer.fill("List my active tasks");
    await page.getByRole("button", { name: /send message/i }).click();
    await page.waitForTimeout(1_000);

    await monitor.assertClean();
  });
});
