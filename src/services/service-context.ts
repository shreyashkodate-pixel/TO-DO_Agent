import type { z } from "zod";
import { asOwnerId, DomainInvariantError, type OwnerId } from "@/domain/ids";
import type { ActorIdentity, TrustedRequestContext } from "@/domain/identity";
import { isTaskOverdue, type Task } from "@/domain/task";
import { ValidationError } from "@/infrastructure/errors";
import { assertValidIanaTimezone } from "@/lib/date-time";
import { validateWithSchema } from "@/validation/common";

/**
 * Deterministic injectable clock used by WP-1C services.
 */
export interface ServiceClock {
  nowIso(): string;
}

/**
 * Operational limit configuration passed into WP-1C services (OD-008).
 */
export interface ServiceConfig {
  readonly conversationMaxMessages: number;
  readonly confirmationExpiryMinutes: number;
}

/**
 * Trusted server-side execution context required by all shared service calls.
 */
export interface ServiceContext {
  readonly identity: ActorIdentity;
  readonly requestId: string;
  readonly timezone: string;
}

/**
 * Task domain entity augmented with deterministic server-computed overdue indicator.
 */
export interface TaskView extends Task {
  readonly isOverdue: boolean;
}

/**
 * Validates and constructs a ServiceContext exclusively from a server-resolved TrustedRequestContext.
 */
export function createServiceContext(trusted: TrustedRequestContext): ServiceContext {
  try {
    const ownerId: OwnerId = asOwnerId(trusted.identity.ownerId);
    const timezone = assertValidIanaTimezone(trusted.timezone);
    const requestId =
      typeof trusted.requestId === "string" && trusted.requestId.trim().length > 0
        ? trusted.requestId.trim()
        : "";
    if (requestId.length === 0) {
      throw new ValidationError("Trusted requestId must be non-empty.");
    }
    return {
      identity: {
        ownerId,
        source: trusted.identity.source,
        isSynthetic: trusted.identity.isSynthetic,
      },
      requestId,
      timezone,
    };
  } catch (err) {
    if (err instanceof DomainInvariantError) {
      throw new ValidationError(err.message, err.details, err);
    }
    throw err;
  }
}

/**
 * Validates and asserts a ServiceContext passed directly to a service method.
 */
export function assertValidServiceContext(ctx: ServiceContext): {
  readonly ownerId: OwnerId;
  readonly requestId: string;
  readonly timezone: string;
} {
  const validated = createServiceContext(ctx);
  return {
    ownerId: validated.identity.ownerId,
    requestId: validated.requestId,
    timezone: validated.timezone,
  };
}

/**
 * Validates unknown service input using a Zod schema and throws ValidationError on failure.
 */
export function parseServiceInput<TSchema extends z.ZodType>(
  schema: TSchema,
  input: unknown,
  message = "The request could not be validated.",
): z.infer<TSchema> {
  const result = validateWithSchema(schema, input);
  if (!result.ok) {
    throw ValidationError.fromIssues(result.issues, message);
  }
  return result.data;
}

/**
 * Derives a TaskView with deterministic isOverdue calculation at `nowIso`.
 */
export function toTaskView(task: Task, nowIso: string): TaskView {
  try {
    return {
      ...task,
      isOverdue: isTaskOverdue(task, nowIso),
    };
  } catch (err) {
    if (err instanceof DomainInvariantError) {
      throw new ValidationError(err.message, err.details, err);
    }
    throw err;
  }
}
