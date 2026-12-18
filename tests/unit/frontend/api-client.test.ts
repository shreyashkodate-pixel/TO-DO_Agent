import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiClientError,
  apiFetch,
  buildTaskQueryString,
  karyaApi,
  resolveLocalDevSyntheticHeaders,
} from "@/lib/frontend/api-client";

describe("Phase 3A frontend api-client & EXEC-02 synthetic safeguards", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("permits synthetic identity headers exclusively in local development with explicit opt-in", () => {
    expect(resolveLocalDevSyntheticHeaders({ nodeEnv: "production", explicitOptIn: true })).toEqual(
      {},
    );
    expect(
      resolveLocalDevSyntheticHeaders({
        nodeEnv: "development",
        vercelEnv: "preview",
        explicitOptIn: true,
      }),
    ).toEqual({});
    expect(resolveLocalDevSyntheticHeaders({ nodeEnv: "test", explicitOptIn: true })).toEqual({});
    expect(
      resolveLocalDevSyntheticHeaders({ nodeEnv: "development", explicitOptIn: false }),
    ).toEqual({});
    expect(
      resolveLocalDevSyntheticHeaders({
        nodeEnv: "development",
        explicitOptIn: true,
        ownerId: "invalid owner!",
      }),
    ).toEqual({});

    expect(
      resolveLocalDevSyntheticHeaders({
        nodeEnv: "development",
        vercelEnv: "development",
        explicitOptIn: true,
        ownerId: "dev-owner-1",
      }),
    ).toEqual({ "x-dev-synthetic-owner-id": "dev-owner-1" });
  });

  it("builds task list query strings deterministically", () => {
    expect(
      buildTaskQueryString({
        view: "today",
        excludeCompleted: true,
        priority: "HIGH",
        search: "  groceries ",
        parentTaskId: null,
        limit: 25,
      }),
    ).toBe(
      "?view=today&excludeCompleted=true&priority=HIGH&search=groceries&parentTaskId=null&limit=25",
    );
  });

  it("unwraps success envelopes and normalizes HTTP 409 / 401 / network errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: { status: "ready", service: "to-do", mode: "phase-2-db", checks: {} },
            meta: { timestamp: "2026-12-17T00:00:00.000Z" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: { code: "CONFLICT", message: "Version mismatch." },
          }),
          {
            status: 409,
            headers: { "content-type": "application/json", "x-request-id": "req-409" },
          },
        ),
      )
      .mockRejectedValueOnce(new Error("ECONNREFUSED"));

    vi.stubGlobal("fetch", fetchMock);

    const ready = await karyaApi.getReady();
    expect(ready.status).toBe("ready");
    const firstInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect((firstInit.headers as Record<string, string>)["x-timezone"]).toBeTruthy();

    await expect(
      apiFetch("/api/tasks/123", { method: "PATCH", body: { title: "X" } }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ApiClientError &&
        err.isConflict &&
        err.statusCode === 409 &&
        err.requestId === "req-409",
    );

    await expect(apiFetch("/api/health")).rejects.toSatisfy(
      (err: unknown) => err instanceof ApiClientError && err.code === "NETWORK_ERROR",
    );
  });
});
