import { describe, expect, it } from "vitest";
import { ForbiddenError } from "@/infrastructure/errors";
import { isStateChangingMethod, validateRequestOrigin } from "@/infrastructure/origin-guard";

describe("origin-guard", () => {
  it("identifies state-changing HTTP methods", () => {
    expect(isStateChangingMethod("POST")).toBe(true);
    expect(isStateChangingMethod("PUT")).toBe(true);
    expect(isStateChangingMethod("PATCH")).toBe(true);
    expect(isStateChangingMethod("DELETE")).toBe(true);
    expect(isStateChangingMethod("GET")).toBe(false);
    expect(isStateChangingMethod("HEAD")).toBe(false);
    expect(isStateChangingMethod("OPTIONS")).toBe(false);
  });

  it("allows safe methods even with cross-origin headers", () => {
    const req = new Request("http://localhost:3000/api/tasks", {
      method: "GET",
      headers: {
        origin: "https://evil.example",
        "sec-fetch-site": "cross-site",
      },
    });
    expect(() => validateRequestOrigin(req)).not.toThrow();
  });

  it("allows mutating requests without Origin header (CLI/test callers)", () => {
    const req = new Request("http://localhost:3000/api/tasks", {
      method: "POST",
    });
    expect(() => validateRequestOrigin(req)).not.toThrow();
  });

  it("allows same-origin mutating requests including forwarded host/proto", () => {
    const direct = new Request("http://localhost:3000/api/tasks", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "sec-fetch-site": "same-origin" },
    });
    expect(() => validateRequestOrigin(direct)).not.toThrow();

    const proxied = new Request("http://127.0.0.1:3000/api/tasks", {
      method: "PATCH",
      headers: {
        origin: "https://karya.example.com",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "karya.example.com",
      },
    });
    expect(() => validateRequestOrigin(proxied)).not.toThrow();
  });

  it("rejects cross-origin, cross-site, null, empty, and malformed Origins with ForbiddenError", () => {
    const cases = [
      new Request("http://localhost:3000/api/tasks", {
        method: "POST",
        headers: { origin: "https://evil.example" },
      }),
      new Request("http://localhost:3000/api/tasks", {
        method: "POST",
        headers: { "sec-fetch-site": "cross-site" },
      }),
      new Request("http://localhost:3000/api/tasks", {
        method: "DELETE",
        headers: { origin: "null" },
      }),
      new Request("http://localhost:3000/api/tasks", {
        method: "POST",
        headers: { origin: "   " },
      }),
      new Request("http://localhost:3000/api/tasks", {
        method: "POST",
        headers: { origin: "not-a-valid-url" },
      }),
    ];

    for (const req of cases) {
      expect(() => validateRequestOrigin(req)).toThrow(ForbiddenError);
    }
  });
});
