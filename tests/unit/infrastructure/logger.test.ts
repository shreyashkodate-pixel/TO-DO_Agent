import { describe, expect, it } from "vitest";
import { createLogger } from "@/infrastructure/logger";
import { runWithRequestContext } from "@/infrastructure/request-context";

describe("createLogger", () => {
  it("emits structured JSON logs with requestId correlation and respects log level", () => {
    const lines: string[] = [];
    const logger = createLogger({
      level: "info",
      service: "todo-backend",
      sink: (line) => lines.push(line),
    });

    runWithRequestContext("corr-logger-001", () => {
      logger.debug("ignored debug message");
      logger.info("Task created", { taskId: "task-123", count: 1 });
    });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0] ?? "{}") as Record<string, unknown>;
    expect(parsed.level).toBe("info");
    expect(parsed.service).toBe("todo-backend");
    expect(parsed.message).toBe("Task created");
    expect(parsed.requestId).toBe("corr-logger-001");
    expect(typeof parsed.timestamp).toBe("string");
    expect(parsed.context).toEqual({ taskId: "task-123", count: 1 });
  });

  it("recursively redacts sensitive fields, Bearer tokens, and safely serializes errors", () => {
    const lines: string[] = [];
    const logger = createLogger({
      level: "debug",
      sink: (line) => lines.push(line),
    });

    const circular: Record<string, unknown> = { safeLabel: "ok" };
    circular.self = circular;

    const err = Object.assign(new Error("Request failed with Bearer super-secret-jwt-token"), {
      code: "TOOL_FAILED",
      statusCode: 502,
    });

    logger.error("Operation failed", {
      secret: "s1",
      clientSecret: "s2",
      token: "t1",
      accessToken: "t2",
      key: "k1",
      apiKey: "k2",
      password: "p1",
      authorization: "Bearer raw-auth-header",
      cookie: "session=xyz",
      connectionString: "postgres://user:pass@host/db",
      DATABASE_URL: "postgres://user:pass@host/db",
      database_url: "postgres://user:pass@host/db",
      nested: [
        {
          publicField: "visible",
          refresh_token: "rt-123",
        },
      ],
      circular,
      err,
    });

    expect(lines).toHaveLength(1);
    const rawLine = lines[0] ?? "";
    expect(rawLine).not.toContain("s1");
    expect(rawLine).not.toContain("s2");
    expect(rawLine).not.toContain("t1");
    expect(rawLine).not.toContain("t2");
    expect(rawLine).not.toContain("k1");
    expect(rawLine).not.toContain("k2");
    expect(rawLine).not.toContain("p1");
    expect(rawLine).not.toContain("raw-auth-header");
    expect(rawLine).not.toContain("session=xyz");
    expect(rawLine).not.toContain("postgres://user:pass");
    expect(rawLine).not.toContain("rt-123");
    expect(rawLine).not.toContain("super-secret-jwt-token");

    const parsed = JSON.parse(rawLine) as {
      context: Record<string, unknown>;
    };
    expect(parsed.context.secret).toBe("[REDACTED]");
    expect(parsed.context.apiKey).toBe("[REDACTED]");
    expect(parsed.context.password).toBe("[REDACTED]");
    expect(parsed.context.authorization).toBe("[REDACTED]");
    expect(parsed.context.cookie).toBe("[REDACTED]");
    expect(parsed.context.connectionString).toBe("[REDACTED]");
    expect(parsed.context.DATABASE_URL).toBe("[REDACTED]");
    expect(parsed.context.database_url).toBe("[REDACTED]");
    expect(parsed.context.nested).toEqual([
      {
        publicField: "visible",
        refresh_token: "[REDACTED]",
      },
    ]);
    expect(parsed.context.circular).toEqual({
      safeLabel: "ok",
      self: "[Circular]",
    });
    expect(parsed.context.err).toEqual({
      name: "Error",
      message: "Request failed with Bearer [REDACTED]",
      code: "TOOL_FAILED",
      statusCode: 502,
    });
  });
});
