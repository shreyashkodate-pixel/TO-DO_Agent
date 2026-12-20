import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AppError,
  ConfirmationRequiredError,
  ConflictError,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  ForbiddenError,
  InternalError,
  ModelUnavailableError,
  NotFoundError,
  PayloadTooLargeError,
  RateLimitedError,
  ToolFailedError,
  UnauthorizedError,
  ValidationError,
  normalizeError,
  normalizeZodError,
  toSafeErrorPayload,
} from "@/infrastructure/errors";
import { runWithRequestContext } from "@/infrastructure/request-context";
import { buildErrorEnvelope, buildSuccessEnvelope } from "@/infrastructure/response";

describe("errors and response envelopes", () => {
  it("maps all 11 error codes to expected HTTP statuses", () => {
    const instances: Array<[AppError, string, number]> = [
      [new ValidationError(), ERROR_CODES.VALIDATION_ERROR, 400],
      [new UnauthorizedError(), ERROR_CODES.UNAUTHORIZED, 401],
      [new ForbiddenError(), ERROR_CODES.FORBIDDEN, 403],
      [new NotFoundError(), ERROR_CODES.NOT_FOUND, 404],
      [new ConflictError(), ERROR_CODES.CONFLICT, 409],
      [new ConfirmationRequiredError(), ERROR_CODES.CONFIRMATION_REQUIRED, 409],
      [new PayloadTooLargeError(), ERROR_CODES.PAYLOAD_TOO_LARGE, 413],
      [new RateLimitedError(), ERROR_CODES.RATE_LIMITED, 429],
      [new ModelUnavailableError(), ERROR_CODES.MODEL_UNAVAILABLE, 503],
      [new ToolFailedError(), ERROR_CODES.TOOL_FAILED, 502],
      [new InternalError(), ERROR_CODES.INTERNAL, 500],
    ];

    expect(Object.keys(ERROR_CODES)).toHaveLength(11);
    for (const [err, code, status] of instances) {
      expect(err.code).toBe(code);
      expect(err.statusCode).toBe(status);
      expect(ERROR_HTTP_STATUS[code as keyof typeof ERROR_HTTP_STATUS]).toBe(status);
    }
  });

  it("normalizes ZodError instances into ValidationError with structured issues", () => {
    const schema = z.object({
      title: z.string().min(1),
      priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]),
    });

    const parsed = schema.safeParse({ title: "", priority: "CRITICAL" });
    expect(parsed.success).toBe(false);
    if (parsed.success) {
      return;
    }

    const normalized = normalizeZodError(parsed.error, "Invalid task payload.");
    expect(normalized).toBeInstanceOf(ValidationError);
    expect(normalized.statusCode).toBe(400);
    expect(normalized.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(normalized.details?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: "title" }),
        expect.objectContaining({ path: "priority" }),
      ]),
    );

    const viaNormalizeError = normalizeError(parsed.error);
    expect(viaNormalizeError).toBeInstanceOf(ValidationError);
  });

  it("strips stack traces, causes, raw internal messages, and sensitive detail keys", () => {
    const secretCause = new Error("postgres://user:supersecret@db.internal:5432/prod");
    const unknownFailure = normalizeError(secretCause);

    expect(unknownFailure).toBeInstanceOf(InternalError);
    expect(unknownFailure.statusCode).toBe(500);

    const safeInternal = toSafeErrorPayload(secretCause);
    expect(safeInternal).toEqual({
      error: {
        code: "INTERNAL",
        message: "An unexpected internal error occurred.",
      },
    });
    expect(JSON.stringify(safeInternal)).not.toContain("supersecret");
    expect(JSON.stringify(safeInternal)).not.toContain("stack");

    const validationWithSensitiveDetail = new ValidationError("Bad input", {
      field: "title",
      apiKey: "secret-api-key",
      nested: {
        token: "secret-token",
        database_url: "postgres://secret",
      },
    });

    const safeValidation = toSafeErrorPayload(validationWithSensitiveDetail);
    expect(safeValidation.error.details).toEqual({
      field: "title",
      apiKey: "[REDACTED]",
      nested: {
        token: "[REDACTED]",
        database_url: "[REDACTED]",
      },
    });
  });

  it("builds framework-independent success and error envelopes with requestId correlation", () => {
    const result = runWithRequestContext("req-abc-123", () =>
      buildSuccessEnvelope(
        { id: "task-1", title: "Write tests" },
        { statusCode: 201, meta: { version: "1" }, timestamp: "2026-12-15T12:00:00.000Z" },
      ),
    );

    expect(result).toEqual({
      statusCode: 201,
      body: {
        data: { id: "task-1", title: "Write tests" },
        meta: {
          version: "1",
          timestamp: "2026-12-15T12:00:00.000Z",
          requestId: "req-abc-123",
        },
      },
    });

    const errorResult = buildErrorEnvelope(new NotFoundError("Task not found."));
    expect(errorResult).toEqual({
      statusCode: 404,
      body: {
        error: {
          code: "NOT_FOUND",
          message: "Task not found.",
        },
      },
    });
  });
});
