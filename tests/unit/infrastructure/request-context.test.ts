import { describe, expect, it } from "vitest";
import {
  getRequestId,
  isValidCorrelationId,
  resolveCorrelationId,
  runWithRequestContext,
} from "@/infrastructure/request-context";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe("request-context", () => {
  it("returns undefined when called outside a request context", () => {
    expect(getRequestId()).toBeUndefined();
  });

  it("preserves valid correlation IDs and falls back to UUID when invalid or missing", () => {
    expect(isValidCorrelationId("req_123-abc.45")).toBe(true);
    expect(resolveCorrelationId("req_123-abc.45")).toBe("req_123-abc.45");

    const invalidCandidates: Array<string | string[] | null | undefined> = [
      undefined,
      null,
      "",
      "   ",
      "bad\ninjection",
      "bad header with spaces",
      "<script>alert(1)</script>",
      "x".repeat(65),
      ["req-1", "req-2"],
    ];

    for (const candidate of invalidCandidates) {
      const resolved = resolveCorrelationId(candidate);
      expect(resolved).toMatch(UUID_REGEX);
    }
  });

  it("isolates request IDs across concurrent async scopes", async () => {
    const observed = await Promise.all([
      runWithRequestContext("req-alpha-1", async () => {
        await new Promise((resolve) => setTimeout(resolve, 15));
        const first = getRequestId();
        await new Promise((resolve) => setTimeout(resolve, 10));
        const second = getRequestId();
        return { first, second };
      }),
      runWithRequestContext("req-beta-2", async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        const first = getRequestId();
        await new Promise((resolve) => setTimeout(resolve, 20));
        const second = getRequestId();
        return { first, second };
      }),
    ]);

    expect(observed[0]).toEqual({ first: "req-alpha-1", second: "req-alpha-1" });
    expect(observed[1]).toEqual({ first: "req-beta-2", second: "req-beta-2" });
    expect(getRequestId()).toBeUndefined();
  });
});
