import { describe, expect, it } from "vitest";
import { asOwnerId, asPendingActionId, asTaskId, DomainInvariantError } from "@/domain/ids";
import {
  createPendingActionEntity,
  DEFAULT_CONFIRMATION_EXPIRY_MINUTES,
  expirePendingAction,
  isPendingActionExpired,
  resolvePendingAction,
} from "@/domain/pending-action";

const OWNER = asOwnerId("owner-1");
const TASK_ID = asTaskId("task-1");
const CREATED_AT = "2026-12-16T10:00:00.000Z";

describe("domain/pending-action (WP-1B)", () => {
  it("applies default 10-minute confirmation TTL (OD-008) and validates bounds", () => {
    expect(DEFAULT_CONFIRMATION_EXPIRY_MINUTES).toBe(10);

    const action = createPendingActionEntity({
      id: asPendingActionId("act-1"),
      ownerId: OWNER,
      actionType: "TASK_DELETE",
      resourceId: TASK_ID,
      summary: "Delete task",
      payload: { taskId: TASK_ID },
      nowIso: CREATED_AT,
    });

    expect(action.status).toBe("PENDING");
    expect(action.expiresAt).toBe("2026-12-16T10:10:00.000Z");
    expect(action.resolvedAt).toBeNull();

    expect(() =>
      createPendingActionEntity({
        id: asPendingActionId("act-bad-ttl"),
        ownerId: OWNER,
        actionType: "TASK_PURGE",
        resourceId: TASK_ID,
        summary: "Purge",
        payload: {},
        nowIso: CREATED_AT,
        expiryMinutes: 0,
      }),
    ).toThrow(DomainInvariantError);

    expect(() =>
      createPendingActionEntity({
        id: asPendingActionId("act-bad-exp"),
        ownerId: OWNER,
        actionType: "TASK_PURGE",
        resourceId: TASK_ID,
        summary: "Purge",
        payload: {},
        nowIso: CREATED_AT,
        expiresAt: CREATED_AT,
      }),
    ).toThrow(DomainInvariantError);
  });

  it("enforces single-use terminal transitions and expiration boundaries", () => {
    const action = createPendingActionEntity({
      id: asPendingActionId("act-1"),
      ownerId: OWNER,
      actionType: "TASK_PURGE",
      resourceId: TASK_ID,
      summary: "Purge task",
      payload: { taskId: TASK_ID },
      nowIso: CREATED_AT,
    });

    expect(isPendingActionExpired(action, "2026-12-16T10:09:59.999Z")).toBe(false);
    expect(isPendingActionExpired(action, "2026-12-16T10:10:00.000Z")).toBe(true);

    expect(() => resolvePendingAction(action, "CONFIRMED", "2026-12-16T10:10:00.000Z")).toThrow(
      DomainInvariantError,
    );

    const expired = expirePendingAction(action, "2026-12-16T10:10:00.000Z");
    expect(expired.status).toBe("EXPIRED");
    expect(expired.resolvedAt).toBe("2026-12-16T10:10:00.000Z");

    expect(() => resolvePendingAction(expired, "CONFIRMED", "2026-12-16T10:10:01.000Z")).toThrow(
      DomainInvariantError,
    );
    expect(() => expirePendingAction(expired, "2026-12-16T10:10:01.000Z")).toThrow(
      DomainInvariantError,
    );

    const confirmed = resolvePendingAction(action, "CONFIRMED", "2026-12-16T10:05:00.000Z");
    expect(confirmed.status).toBe("CONFIRMED");
    expect(() => resolvePendingAction(confirmed, "CANCELLED", "2026-12-16T10:06:00.000Z")).toThrow(
      DomainInvariantError,
    );

    const cancelled = resolvePendingAction(action, "CANCELLED", "2026-12-16T10:05:00.000Z");
    expect(cancelled.status).toBe("CANCELLED");
  });
});
