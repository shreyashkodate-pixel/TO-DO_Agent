import type { z } from "zod";
import type { ActorIdentity } from "@/domain/identity";
import type { AgentRunId, ConversationId, OwnerId } from "@/domain/ids";
import type { ExecutionTracePort } from "@/domain/ports/execution-trace-port";
import type { ErrorCode } from "@/infrastructure/errors";
import { redactLogValue } from "@/infrastructure/logger";

export const AGENT_ROLE_IDS = [
  "task-agent",
  "planning-agent",
  "priority-agent",
  "reminder-agent",
  "productivity-agent",
  "habit-agent",
  "research-agent",
  "memory-agent",
] as const;

export type AgentRoleId = (typeof AGENT_ROLE_IDS)[number];

export const AGENT_CAPABILITIES = [
  "task:read",
  "task:create",
  "task:update",
  "task:complete",
  "task:reopen",
  "task:restore",
  "task:delete:request",
  "task:priority:update",
] as const;

export type AgentCapability = (typeof AGENT_CAPABILITIES)[number];

export interface ToolSuccess<T> {
  readonly ok: true;
  readonly data: T;
  readonly meta?: {
    readonly requestId?: string;
    readonly durationMs?: number;
  };
}

export interface ToolFailure {
  readonly ok: false;
  readonly error: {
    readonly code: ErrorCode;
    readonly message: string;
    readonly retryable?: boolean;
  };
}

export type ToolResult<T> = ToolSuccess<T> | ToolFailure;

export interface ToolLifecycleHookEvent {
  readonly eventType: "tool.started" | "tool.completed" | "tool.failed";
  readonly agentId: AgentRoleId;
  readonly toolId: string;
  readonly toolVersion: number;
  readonly stepIndex: number;
  readonly ok?: boolean;
  readonly errorCode?: ErrorCode;
  readonly durationMs?: number;
  readonly summary: string;
}

export interface TrustedToolContext {
  readonly identity: ActorIdentity;
  readonly ownerId: OwnerId;
  readonly conversationId: ConversationId;
  readonly requestId: string;
  readonly runId: AgentRunId | null;
  readonly timezone: string;
  readonly agentId: AgentRoleId;
  readonly agentVersion: string;
  readonly stepIndex: number;
  readonly grantedPermissions: ReadonlySet<AgentCapability>;
  readonly executionTracePort?: ExecutionTracePort;
  readonly onLifecycleEvent?: (event: ToolLifecycleHookEvent) => void;
}

export interface ToolDefinition<TInput = unknown, TOutput = unknown> {
  readonly id: string;
  readonly version: number;
  readonly description: string;
  readonly inputSchema: z.ZodType<TInput>;
  readonly requiredPermissions: readonly AgentCapability[];
  readonly allowedAgents: readonly AgentRoleId[];
  readonly isMutating: boolean;
  readonly isDestructive: boolean;
  readonly idempotent: boolean;
  execute(input: TInput, context: TrustedToolContext): Promise<TOutput>;
}

const CONTENT_TEXT_KEYS = new Set(["title", "description", "reason", "search", "query", "message"]);

/**
 * Produces a minimized, secret-redacted argument summary for AgentRun/ToolExecutionTrace persistence
 * without exposing raw sensitive values or full task content (NFR-OBS-001, §4.12).
 */
export function buildRedactedArgsSummary(rawInput: unknown): Record<string, unknown> {
  if (typeof rawInput !== "object" || rawInput === null || Array.isArray(rawInput)) {
    return { kind: typeof rawInput };
  }

  const redacted = redactLogValue(rawInput) as Record<string, unknown>;
  const summary: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(redacted)) {
    if (key === "userId" || key === "ownerId") {
      summary[`forged_${key}`] = "[REJECTED]";
      continue;
    }
    if (CONTENT_TEXT_KEYS.has(key) && typeof value === "string") {
      summary[`${key}Length`] = value.length;
      continue;
    }
    if (key === "patch" && typeof value === "object" && value !== null && !Array.isArray(value)) {
      summary.patchFields = Object.keys(value);
      continue;
    }
    summary[key] = value;
  }

  return summary;
}

/**
 * Produces a safe compact summary of a successful tool execution result without private descriptions.
 */
export function buildSafeResultSummary(toolId: string, data: unknown): Record<string, unknown> {
  if (typeof data !== "object" || data === null) {
    return { toolId, ok: true };
  }
  const obj = data as Record<string, unknown>;
  const summary: Record<string, unknown> = { toolId, ok: true };
  if (typeof obj.status === "string") {
    summary.status = obj.status;
  }
  if (typeof obj.id === "string") {
    summary.resourceId = obj.id;
  }
  if (typeof obj.confirmationId === "string") {
    summary.confirmationId = obj.confirmationId;
  }
  if (Array.isArray(obj.items)) {
    summary.itemCount = obj.items.length;
  }
  if (typeof obj.totalCount === "number") {
    summary.totalCount = obj.totalCount;
  }
  return summary;
}
