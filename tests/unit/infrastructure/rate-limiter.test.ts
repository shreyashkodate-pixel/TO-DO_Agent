import { describe, expect, it } from "vitest";
import {
  buildRateLimitHeaders,
  createRateLimiter,
  DEFAULT_RATE_LIMITS,
  extractClientIp,
  getSharedRateLimiter,
  resolveRateLimitBucket,
} from "@/infrastructure/rate-limiter";

describe("rate-limiter", () => {
  it("enforces approved default thresholds across all buckets", () => {
    expect(DEFAULT_RATE_LIMITS.chat).toEqual({ maxRequests: 15, windowMs: 60_000 });
    expect(DEFAULT_RATE_LIMITS.tts).toEqual({ maxRequests: 20, windowMs: 60_000 });
    expect(DEFAULT_RATE_LIMITS.mutation).toEqual({ maxRequests: 60, windowMs: 60_000 });
    expect(DEFAULT_RATE_LIMITS.read).toEqual({ maxRequests: 120, windowMs: 60_000 });
    expect(DEFAULT_RATE_LIMITS.public).toEqual({ maxRequests: 60, windowMs: 60_000 });
  });

  it("allows up to maxRequests within a window, blocks after, and resets on expiry", () => {
    let now = 1_700_000_000_000;
    const limiter = createRateLimiter({
      clock: () => now,
      limits: { chat: { maxRequests: 2, windowMs: 60_000 } },
    });

    const first = limiter.consume("chat", "owner:a");
    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(1);
    expect(buildRateLimitHeaders(first)["Retry-After"]).toBeUndefined();

    const second = limiter.consume("chat", "owner:a");
    expect(second.allowed).toBe(true);
    expect(second.remaining).toBe(0);

    const blocked = limiter.consume("chat", "owner:a");
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBe(60);
    const blockedHeaders = buildRateLimitHeaders(blocked);
    expect(blockedHeaders["Retry-After"]).toBe("60");
    expect(blockedHeaders["X-RateLimit-Limit"]).toBe("2");
    expect(blockedHeaders["X-RateLimit-Remaining"]).toBe("0");
    expect(blockedHeaders["X-RateLimit-Reset"]).toBe(String(Math.ceil((now + 60_000) / 1_000)));

    now += 60_000;
    const reset = limiter.consume("chat", "owner:a");
    expect(reset.allowed).toBe(true);
    expect(reset.remaining).toBe(1);
  });

  it("isolates limits per owner and per bucket", () => {
    const limiter = createRateLimiter({
      clock: () => 1_000,
      limits: {
        chat: { maxRequests: 1, windowMs: 60_000 },
        tts: { maxRequests: 1, windowMs: 60_000 },
      },
    });

    expect(limiter.consume("chat", "owner:a").allowed).toBe(true);
    expect(limiter.consume("chat", "owner:a").allowed).toBe(false);
    expect(limiter.consume("chat", "owner:b").allowed).toBe(true);
    expect(limiter.consume("tts", "owner:a").allowed).toBe(true);
  });

  it("prunes expired keys and evicts oldest entries at maxKeys capacity", () => {
    let now = 1_000;
    const limiter = createRateLimiter({
      clock: () => now,
      maxKeys: 2,
      limits: { read: { maxRequests: 5, windowMs: 1_000 } },
    });

    limiter.consume("read", "owner:1");
    limiter.consume("read", "owner:2");
    expect(limiter.size()).toBe(2);

    limiter.consume("read", "owner:3");
    expect(limiter.size()).toBe(2);

    now += 2_000;
    limiter.consume("read", "owner:4");
    expect(limiter.size()).toBe(1);
  });

  it("returns the same shared limiter instance across calls", () => {
    expect(getSharedRateLimiter()).toBe(getSharedRateLimiter());
  });

  it("resolves buckets accurately and sanitizes client IPs", () => {
    expect(resolveRateLimitBucket("/api/chat", "POST")).toBe("chat");
    expect(resolveRateLimitBucket("/api/chat/", "post")).toBe("chat");
    expect(resolveRateLimitBucket("/api/voice/tts", "POST")).toBe("tts");
    expect(resolveRateLimitBucket("/api/health", "GET")).toBe("public");
    expect(resolveRateLimitBucket("/api/ready", "GET")).toBe("public");
    expect(resolveRateLimitBucket("/api/tasks", "GET")).toBe("read");
    expect(resolveRateLimitBucket("/api/tasks", "POST")).toBe("mutation");
    expect(resolveRateLimitBucket("/api/lists/abc", "DELETE")).toBe("mutation");

    const reqForwarded = new Request("http://localhost/api/health", {
      headers: { "x-forwarded-for": "203.0.113.10, 10.0.0.1" },
    });
    expect(extractClientIp(reqForwarded)).toBe("203.0.113.10");

    const reqReal = new Request("http://localhost/api/health", {
      headers: { "x-real-ip": "198.51.100.7" },
    });
    expect(extractClientIp(reqReal)).toBe("198.51.100.7");

    const reqInvalid = new Request("http://localhost/api/health", {
      headers: { "x-forwarded-for": "not-an-ip;drop" },
    });
    expect(extractClientIp(reqInvalid)).toBe("local");
  });
});
