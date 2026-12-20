import { afterEach, describe, expect, it } from "vitest";
import { parseJsonRequestBody } from "@/app/api/_lib/route-handler";
import { createApiRuntime, resetApiRuntime, setTestApiRuntime } from "@/app/api/_lib/runtime";
import { POST as postChat } from "@/app/api/chat/route";
import { GET as getHealth } from "@/app/api/health/route";
import { GET as listTasks, POST as createTask } from "@/app/api/tasks/route";
import { POST as postVoiceTts } from "@/app/api/voice/tts/route";
import { asOwnerId } from "@/domain/ids";
import { parseEnv } from "@/infrastructure/env";
import { ERROR_CODES, PayloadTooLargeError, ValidationError } from "@/infrastructure/errors";
import { createTestIdentityResolver } from "@/infrastructure/identity-resolver";
import { createRateLimiter } from "@/infrastructure/rate-limiter";
import { MAX_HTTP_JSON_BODY_BYTES } from "@/validation/api";

function buildTestEnv() {
  return parseEnv({
    NODE_ENV: "test",
    IDENTITY_MODE: "synthetic",
    ENABLE_SYNTHETIC_IDENTITY: "true",
    AI_MODE: "mock",
  });
}

describe("WP-4E.1 Security Foundations API Integration", () => {
  afterEach(() => {
    resetApiRuntime();
  });

  it("shares rate-limit counters across createApiRuntime() calls when no override is supplied", () => {
    const env = buildTestEnv();
    const runtimeA = createApiRuntime({ env });
    const runtimeB = createApiRuntime({ env });
    expect(runtimeA.rateLimiter).toBe(runtimeB.rateLimiter);
  });

  it("enforces owner-isolated rate limits with 429, Retry-After, and X-RateLimit-* headers", async () => {
    const limiter = createRateLimiter({
      clock: () => 1_700_000_000_000,
      limits: {
        chat: { maxRequests: 1, windowMs: 60_000 },
        tts: { maxRequests: 1, windowMs: 60_000 },
        mutation: { maxRequests: 2, windowMs: 60_000 },
        read: { maxRequests: 2, windowMs: 60_000 },
        public: { maxRequests: 1, windowMs: 60_000 },
      },
    });
    const env = buildTestEnv();
    let activeOwner = "owner-alpha";
    setTestApiRuntime(
      createApiRuntime({
        env,
        rateLimiter: limiter,
        identityResolver: {
          resolve: async () => ({
            ownerId: asOwnerId(activeOwner),
            mode: "synthetic" as const,
            source: "synthetic_test" as const,
            isSynthetic: true as const,
          }),
        },
      }),
    );

    const chatOk = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "hi" }),
      }),
    );
    expect(chatOk.status).toBe(200);
    expect(chatOk.headers.get("X-RateLimit-Limit")).toBe("1");
    expect(chatOk.headers.get("X-RateLimit-Remaining")).toBe("0");

    const chatBlocked = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "again" }),
      }),
    );
    expect(chatBlocked.status).toBe(429);
    expect(chatBlocked.headers.get("Retry-After")).toBe("60");
    const chatErr = (await chatBlocked.json()) as { error: { code: string } };
    expect(chatErr.error.code).toBe(ERROR_CODES.RATE_LIMITED);

    // Separate owner is isolated from owner-alpha's chat limit
    activeOwner = "owner-beta";
    const chatBeta = await postChat(
      new Request("http://localhost/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "hi from beta" }),
      }),
    );
    expect(chatBeta.status).toBe(200);

    // TTS mock endpoint enforces rate limit independently
    const ttsOk = await postVoiceTts(
      new Request("http://localhost/api/voice/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "hello", bcp47: "en-IN" }),
      }),
    );
    expect(ttsOk.status).toBe(200);
    const ttsBlocked = await postVoiceTts(
      new Request("http://localhost/api/voice/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: "hello again", bcp47: "en-IN" }),
      }),
    );
    expect(ttsBlocked.status).toBe(429);
    expect(ttsBlocked.headers.get("Retry-After")).toBe("60");

    // Public probe enforces IP rate limit
    const healthOk = await getHealth(
      new Request("http://localhost/api/health", {
        headers: { "x-forwarded-for": "192.0.2.5" },
      }),
    );
    expect(healthOk.status).toBe(200);
    const healthBlocked = await getHealth(
      new Request("http://localhost/api/health", {
        headers: { "x-forwarded-for": "192.0.2.5" },
      }),
    );
    expect(healthBlocked.status).toBe(429);
  });

  it("rejects cross-origin state-changing requests with 403 and allows same-origin", async () => {
    setTestApiRuntime(
      createApiRuntime({
        env: buildTestEnv(),
        rateLimiter: createRateLimiter(),
        identityResolver: createTestIdentityResolver({
          env: buildTestEnv(),
          testOverrideOwnerId: "owner-origin",
        }),
      }),
    );

    const crossOrigin = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://attacker.example",
        },
        body: JSON.stringify({ title: "blocked" }),
      }),
    );
    expect(crossOrigin.status).toBe(403);
    const errBody = (await crossOrigin.json()) as { error: { code: string } };
    expect(errBody.error.code).toBe(ERROR_CODES.FORBIDDEN);

    const sameOrigin = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost",
        },
        body: JSON.stringify({ title: "allowed" }),
      }),
    );
    expect(sameOrigin.status).toBe(201);

    // Safe GET request is unaffected by cross-origin header
    const readRes = await listTasks(
      new Request("http://localhost/api/tasks", {
        method: "GET",
        headers: { origin: "https://attacker.example" },
      }),
    );
    expect(readRes.status).toBe(200);
  });

  it("returns HTTP 413 PAYLOAD_TOO_LARGE on oversized Content-Length and chunked streams without full buffering", async () => {
    let chunksPulled = 0;
    let canceled = false;

    // Fast-path Content-Length rejection before pulling any chunks
    const declaredBigStream = new ReadableStream<Uint8Array>({
      pull() {
        chunksPulled += 1;
      },
      cancel() {
        canceled = true;
      },
    });
    const declaredBigReq = new Request("http://localhost/api/tasks", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": String(MAX_HTTP_JSON_BODY_BYTES + 1),
      },
      body: declaredBigStream,
      // @ts-expect-error Node fetch requires duplex for streaming request bodies
      duplex: "half",
    });
    await expect(parseJsonRequestBody(declaredBigReq)).rejects.toThrow(PayloadTooLargeError);
    expect(chunksPulled).toBe(0);
    expect(canceled).toBe(true);

    // Spoofed small Content-Length with oversized chunked stream cancels mid-stream
    let chunkedPulled = 0;
    let chunkedCanceled = false;
    const oversizedChunk = new Uint8Array(40 * 1024).fill(0x61);
    const chunkedStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunkedPulled += 1;
        controller.enqueue(oversizedChunk);
        if (chunkedPulled >= 10) {
          controller.close();
        }
      },
      cancel() {
        chunkedCanceled = true;
      },
    });
    const chunkedReq = new Request("http://localhost/api/tasks", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": "10",
      },
      body: chunkedStream,
      // @ts-expect-error Node fetch requires duplex for streaming request bodies
      duplex: "half",
    });
    await expect(parseJsonRequestBody(chunkedReq)).rejects.toThrow(PayloadTooLargeError);
    expect(chunkedCanceled).toBe(true);
    expect(chunkedPulled).toBeLessThan(4);

    // API route surfaces HTTP 413 PAYLOAD_TOO_LARGE
    setTestApiRuntime(
      createApiRuntime({
        env: buildTestEnv(),
        rateLimiter: createRateLimiter(),
        identityResolver: createTestIdentityResolver({
          env: buildTestEnv(),
          testOverrideOwnerId: "owner-size",
        }),
      }),
    );
    const oversizedRes = await createTask(
      new Request("http://localhost/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ title: "x".repeat(MAX_HTTP_JSON_BODY_BYTES + 10) }),
      }),
    );
    expect(oversizedRes.status).toBe(413);
    const oversizedBody = (await oversizedRes.json()) as { error: { code: string } };
    expect(oversizedBody.error.code).toBe(ERROR_CODES.PAYLOAD_TOO_LARGE);
  });

  it("enforces exact byte boundaries including multi-byte UTF-8, invalid UTF-8, malformed JSON, and allowEmptyBody", async () => {
    const prefix = '{"title":"';
    const suffix = '"}';
    const maxTitleBytes = MAX_HTTP_JSON_BODY_BYTES - prefix.length - suffix.length;

    const exactReq = new Request("http://localhost/api/tasks", {
      method: "POST",
      body: `${prefix}${"a".repeat(maxTitleBytes)}${suffix}`,
    });
    expect(await parseJsonRequestBody(exactReq)).toEqual({ title: "a".repeat(maxTitleBytes) });

    // Hindi Devanagari char is 3 bytes in UTF-8
    const devanagariCount = Math.floor(maxTitleBytes / 3) + 1;
    const utf8OverflowReq = new Request("http://localhost/api/tasks", {
      method: "POST",
      body: `${prefix}${"क".repeat(devanagariCount)}${suffix}`,
    });
    await expect(parseJsonRequestBody(utf8OverflowReq)).rejects.toThrow(PayloadTooLargeError);

    const invalidUtf8Req = new Request("http://localhost/api/tasks", {
      method: "POST",
      body: new Uint8Array([0xff, 0xfe, 0xfd]),
    });
    await expect(parseJsonRequestBody(invalidUtf8Req)).rejects.toThrow(ValidationError);

    const malformedReq = new Request("http://localhost/api/tasks", {
      method: "POST",
      body: "{bad json",
    });
    await expect(parseJsonRequestBody(malformedReq)).rejects.toThrow(ValidationError);

    const nullEmptyAllowed = new Request("http://localhost/api/tasks", { method: "POST" });
    expect(await parseJsonRequestBody(nullEmptyAllowed, { allowEmptyBody: true })).toEqual({});

    const nullEmptyRejected = new Request("http://localhost/api/tasks", { method: "POST" });
    await expect(parseJsonRequestBody(nullEmptyRejected)).rejects.toThrow(ValidationError);
  });
});
