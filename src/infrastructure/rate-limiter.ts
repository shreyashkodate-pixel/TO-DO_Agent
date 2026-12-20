export type RateLimitBucket = "chat" | "tts" | "mutation" | "read" | "public";

export interface RateLimitPolicy {
  readonly maxRequests: number;
  readonly windowMs: number;
}

export const DEFAULT_RATE_LIMIT_MAX_KEYS = 10_000;

export const DEFAULT_RATE_LIMITS: Readonly<Record<RateLimitBucket, RateLimitPolicy>> = {
  chat: { maxRequests: 15, windowMs: 60_000 },
  tts: { maxRequests: 20, windowMs: 60_000 },
  mutation: { maxRequests: 60, windowMs: 60_000 },
  read: { maxRequests: 120, windowMs: 60_000 },
  public: { maxRequests: 60, windowMs: 60_000 },
};

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly bucket: RateLimitBucket;
  readonly limit: number;
  readonly remaining: number;
  readonly resetAtMs: number;
  readonly retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(bucket: RateLimitBucket, identityKey: string): RateLimitResult;
  size(): number;
}

export interface CreateRateLimiterOptions {
  readonly limits?: Partial<Record<RateLimitBucket, RateLimitPolicy>>;
  readonly maxKeys?: number;
  readonly clock?: () => number;
}

interface WindowEntry {
  count: number;
  resetAtMs: number;
}

/**
 * Creates a bounded, in-memory fixed-window rate limiter with lazy expiry cleanup.
 * Note: state is per server process. Distributed rate limiting is deferred to Phase 5 (OD-030).
 */
export function createRateLimiter(options: CreateRateLimiterOptions = {}): RateLimiter {
  const clock = options.clock ?? Date.now;
  const maxKeys = Math.max(1, Math.floor(options.maxKeys ?? DEFAULT_RATE_LIMIT_MAX_KEYS));
  const limits: Record<RateLimitBucket, RateLimitPolicy> = {
    chat: options.limits?.chat ?? DEFAULT_RATE_LIMITS.chat,
    tts: options.limits?.tts ?? DEFAULT_RATE_LIMITS.tts,
    mutation: options.limits?.mutation ?? DEFAULT_RATE_LIMITS.mutation,
    read: options.limits?.read ?? DEFAULT_RATE_LIMITS.read,
    public: options.limits?.public ?? DEFAULT_RATE_LIMITS.public,
  };

  const entries = new Map<string, WindowEntry>();

  function pruneExpired(nowMs: number): void {
    for (const [key, entry] of entries) {
      if (entry.resetAtMs <= nowMs) {
        entries.delete(key);
      }
    }
  }

  function evictIfAtCapacity(nowMs: number): void {
    if (entries.size < maxKeys) {
      return;
    }
    pruneExpired(nowMs);
    while (entries.size >= maxKeys) {
      const oldestKey = entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      entries.delete(oldestKey);
    }
  }

  return {
    consume(bucket: RateLimitBucket, identityKey: string): RateLimitResult {
      const policy = limits[bucket];
      const nowMs = clock();
      const mapKey = `${bucket}:${identityKey}`;

      const existing = entries.get(mapKey);
      if (existing === undefined || existing.resetAtMs <= nowMs) {
        if (existing !== undefined) {
          entries.delete(mapKey);
        }
        evictIfAtCapacity(nowMs);
        const resetAtMs = nowMs + policy.windowMs;
        entries.set(mapKey, { count: 1, resetAtMs });
        return {
          allowed: true,
          bucket,
          limit: policy.maxRequests,
          remaining: Math.max(0, policy.maxRequests - 1),
          resetAtMs,
          retryAfterSeconds: 0,
        };
      }

      if (existing.count >= policy.maxRequests) {
        const retryAfterMs = Math.max(1_000, existing.resetAtMs - nowMs);
        return {
          allowed: false,
          bucket,
          limit: policy.maxRequests,
          remaining: 0,
          resetAtMs: existing.resetAtMs,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
        };
      }

      existing.count += 1;
      return {
        allowed: true,
        bucket,
        limit: policy.maxRequests,
        remaining: Math.max(0, policy.maxRequests - existing.count),
        resetAtMs: existing.resetAtMs,
        retryAfterSeconds: 0,
      };
    },

    size(): number {
      return entries.size;
    },
  };
}

const SHARED_LIMITER_SYMBOL = Symbol.for("karya.sharedRateLimiter");

type GlobalWithRateLimiter = typeof globalThis & {
  [SHARED_LIMITER_SYMBOL]?: RateLimiter;
};

/**
 * Returns the single shared bounded in-memory rate limiter for the current server process.
 * Stored on globalThis so separate Next.js route bundles in the same Node process share counters.
 */
export function getSharedRateLimiter(): RateLimiter {
  const g = globalThis as GlobalWithRateLimiter;
  if (g[SHARED_LIMITER_SYMBOL] === undefined) {
    g[SHARED_LIMITER_SYMBOL] = createRateLimiter();
  }
  return g[SHARED_LIMITER_SYMBOL];
}

export function resolveRateLimitBucket(pathname: string, method: string): RateLimitBucket {
  const normalizedMethod = method.toUpperCase();
  const normalizedPath =
    pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;

  if (normalizedPath === "/api/health" || normalizedPath === "/api/ready") {
    return "public";
  }

  if (normalizedMethod === "POST" && normalizedPath === "/api/chat") {
    return "chat";
  }

  if (normalizedMethod === "POST" && normalizedPath === "/api/voice/tts") {
    return "tts";
  }

  if (normalizedMethod === "GET" || normalizedMethod === "HEAD" || normalizedMethod === "OPTIONS") {
    return "read";
  }

  return "mutation";
}

function sanitizeIpCandidate(raw: string | null): string | null {
  if (raw === null) {
    return null;
  }
  const first = raw.split(",")[0]?.trim();
  if (!first || first.length > 64) {
    return null;
  }
  if (!/^[0-9a-fA-F.:]+$/.test(first)) {
    return null;
  }
  return first;
}

export function extractClientIp(request: Request): string {
  return (
    sanitizeIpCandidate(request.headers.get("x-forwarded-for")) ??
    sanitizeIpCandidate(request.headers.get("x-real-ip")) ??
    "local"
  );
}

export function buildRateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.resetAtMs / 1_000)),
  };

  if (!result.allowed) {
    headers["Retry-After"] = String(Math.max(1, result.retryAfterSeconds));
  }

  return headers;
}
