import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDefaultOrchestratorRuntime } from "@/agent/orchestrator/default-orchestrator";
import { GET as getHealth } from "@/app/api/health/route";
import { GET as getReady } from "@/app/api/ready/route";
import { GET as listTasks } from "@/app/api/tasks/route";
import {
  resolveRequestTimezone,
  toHttpErrorResponse,
  withAuthenticatedApi,
  withPublicApi,
} from "@/app/api/_lib/route-handler";
import { createApiRuntime, resetApiRuntime, setTestApiRuntime } from "@/app/api/_lib/runtime";
import { DomainInvariantError } from "@/domain/ids";
import { parseEnv, type AppEnv } from "@/infrastructure/env";
import { ERROR_CODES } from "@/infrastructure/errors";
import { createTestIdentityResolver } from "@/infrastructure/identity-resolver";
import { REQUEST_ID_HEADER } from "@/infrastructure/request-context";
import * as dateTime from "@/lib/date-time";

vi.mock("@/lib/date-time", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/date-time")>();
  return {
    ...actual,
    assertValidIanaTimezone: vi.fn(actual.assertValidIanaTimezone),
  };
});

function buildTestEnv(overrides: Record<string, string | undefined> = {}): AppEnv {
  return parseEnv({
    NODE_ENV: "test",
    IDENTITY_MODE: "synthetic",
    ENABLE_SYNTHETIC_IDENTITY: "true",
    AI_MODE: "mock",
    ...overrides,
  });
}

describe("API /health, /ready, correlation & fail-closed identity", () => {
  beforeEach(() => {
    resetApiRuntime();
  });

  afterEach(() => {
    resetApiRuntime();
  });

  it("serves GET /api/health without auth, preserves x-request-id, and never discloses DB/secrets", async () => {
    const req = new Request("http://localhost/api/health", {
      headers: { [REQUEST_ID_HEADER]: "probe-health-1" },
    });
    const res = await getHealth(req);
    const body = (await res.json()) as {
      data: { status: string; service: string; mode: string };
      meta: { requestId: string; timestamp: string };
    };

    expect(res.status).toBe(200);
    expect(res.headers.get(REQUEST_ID_HEADER)).toBe("probe-health-1");
    expect(body.data).toEqual({
      status: "ok",
      service: "to-do",
      mode: "phase-1",
    });
    expect(body.meta.requestId).toBe("probe-health-1");
    expect(JSON.stringify(body)).not.toMatch(/postgres|supabase|drizzle|secret|password/i);
  });

  it("serves GET /api/ready (200 healthy without DB claims, 503 when runtime/config fails)", async () => {
    const healthyRuntime = createApiRuntime({ env: buildTestEnv() });
    setTestApiRuntime(healthyRuntime);

    const readyRes = await getReady(new Request("http://localhost/api/ready"));
    const readyBody = (await readyRes.json()) as {
      data: { status: string; checks: Record<string, string> };
    };

    expect(readyRes.status).toBe(200);
    expect(readyBody.data.status).toBe("ready");
    expect(readyBody.data.checks).toEqual({
      config: "ok",
      inMemoryRuntime: "ok",
      modelFactory: "mock_ready",
    });
    expect(JSON.stringify(readyBody)).not.toMatch(/postgres|supabase|drizzle/i);

    // Unready simulation: invalid aiMode or failing modelFactory returns 503
    setTestApiRuntime({
      ...healthyRuntime,
      env: { ...healthyRuntime.env, aiMode: "live" as unknown as "mock" },
    });
    const unreadyRes = await getReady(new Request("http://localhost/api/ready"));
    const unreadyBody = (await unreadyRes.json()) as {
      error: { code: string; message: string };
    };
    expect(unreadyRes.status).toBe(503);
    expect(unreadyBody.error.code).toBe(ERROR_CODES.MODEL_UNAVAILABLE);

    // Unready when modelFactory returns null/undefined model
    setTestApiRuntime({
      ...healthyRuntime,
      orchestratorRuntime: {
        ...healthyRuntime.orchestratorRuntime,
        modelFactory: {
          mode: "mock",
          getConfig: healthyRuntime.orchestratorRuntime.modelFactory.getConfig,
          getModel: () => undefined as never,
        },
      },
    });
    expect((await getReady(new Request("http://localhost/api/ready"))).status).toBe(503);

    // Direct composition guard checks
    expect(() =>
      createDefaultOrchestratorRuntime({
        taskToolsDeps: {
          taskService: healthyRuntime.services.taskService,
          confirmationService: healthyRuntime.services.confirmationService,
        },
        conversationHistoryPort: healthyRuntime.services.conversationService,
        executionTracePort: healthyRuntime.services.executionTraceService,
        env: { ...healthyRuntime.env, aiMode: "live" as unknown as "mock" },
      }),
    ).toThrow();
    const defaultClockOrch = createDefaultOrchestratorRuntime({
      taskToolsDeps: {
        taskService: healthyRuntime.services.taskService,
        confirmationService: healthyRuntime.services.confirmationService,
      },
      conversationHistoryPort: healthyRuntime.services.conversationService,
      executionTracePort: healthyRuntime.services.executionTraceService,
      env: healthyRuntime.env,
    });
    expect(defaultClockOrch.orchestrator).toBeDefined();

    // Unready when env is completely missing/failing default resolution
    resetApiRuntime();
    const prevNodeEnv = process.env.NODE_ENV;
    delete (process.env as Record<string, string | undefined>).NODE_ENV;
    try {
      const missingEnvRes = await getReady(new Request("http://localhost/api/ready"));
      expect(missingEnvRes.status).toBe(503);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    }
  });

  it("enforces fail-closed OD-006 identity resolution, rejects untrusted headers, and validates x-timezone", async () => {
    // 1. Production environment must always reject with 401
    const prodEnv = buildTestEnv({
      NODE_ENV: "production",
      APP_ENV: "production",
      IDENTITY_MODE: "disabled",
      ENABLE_SYNTHETIC_IDENTITY: "false",
    });
    setTestApiRuntime(createApiRuntime({ env: prodEnv }));

    const prodRes = await listTasks(
      new Request("http://localhost/api/tasks", {
        headers: {
          "x-user-id": "attacker",
          "x-dev-synthetic-owner-id": "attacker",
        },
      }),
    );
    const prodBody = (await prodRes.json()) as { error: { code: string } };
    expect(prodRes.status).toBe(401);
    expect(prodBody.error.code).toBe(ERROR_CODES.UNAUTHORIZED);

    // 2. Test env without testOverrideOwnerId rejects unauthenticated HTTP headers with 401
    const testEnv = buildTestEnv();
    setTestApiRuntime(
      createApiRuntime({
        env: testEnv,
        identityResolver: createTestIdentityResolver({ env: testEnv }),
      }),
    );
    const noIdRes = await listTasks(
      new Request("http://localhost/api/tasks", {
        headers: {
          "x-dev-synthetic-owner-id": "user-spoofed",
          "x-user-id": "user-spoofed",
        },
      }),
    );
    expect(noIdRes.status).toBe(401);

    // 3. Trusted test resolver succeeds, regenerates unsafe correlation ID, and rejects invalid x-timezone
    setTestApiRuntime(
      createApiRuntime({
        env: testEnv,
        identityResolver: createTestIdentityResolver({
          env: testEnv,
          testOverrideOwnerId: "owner-alpha",
        }),
      }),
    );

    const invalidTzRes = await listTasks(
      new Request("http://localhost/api/tasks", {
        headers: {
          "x-timezone": "Invalid/Mars_City",
          [REQUEST_ID_HEADER]: "bad id with spaces!@#",
        },
      }),
    );
    const invalidTzBody = (await invalidTzRes.json()) as { error: { code: string } };
    expect(invalidTzRes.status).toBe(400);
    expect(invalidTzBody.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(invalidTzRes.headers.get(REQUEST_ID_HEADER)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/i);

    const validRes = await listTasks(
      new Request("http://localhost/api/tasks", {
        headers: {
          "x-timezone": "Asia/Kolkata",
          [REQUEST_ID_HEADER]: "safe-req-99",
        },
      }),
    );
    expect(validRes.status).toBe(200);
    expect(validRes.headers.get(REQUEST_ID_HEADER)).toBe("safe-req-99");

    // Non-Error throw inside withAuthenticatedApi and DomainInvariantError in toHttpErrorResponse
    const nonErrRes = await withAuthenticatedApi(
      new Request("http://localhost/api/tasks"),
      async () => {
        throw "raw string fault";
      },
    );
    expect(nonErrRes.status).toBe(500);
    const domainErrRes = toHttpErrorResponse(
      new DomainInvariantError("VALIDATION_ERROR", "Bad invariant"),
      "req-dom",
    );
    expect(domainErrRes.status).toBe(400);
    const pubErrRes = await withPublicApi(new Request("http://localhost/api/health"), async () => {
      throw new DomainInvariantError("VALIDATION_ERROR", "Public validation err");
    });
    expect(pubErrRes.status).toBe(400);
  });

  it("rethrows non-DomainInvariantError failures from resolveRequestTimezone unchanged", () => {
    const unexpectedFault = new TypeError("Unexpected timezone lookup failure");
    vi.mocked(dateTime.assertValidIanaTimezone).mockImplementationOnce(() => {
      throw unexpectedFault;
    });

    expect(() =>
      resolveRequestTimezone(
        new Request("http://localhost/api/tasks", {
          headers: { "x-timezone": "Asia/Kolkata" },
        }),
      ),
    ).toThrow(unexpectedFault);
  });
});
