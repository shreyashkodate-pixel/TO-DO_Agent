import { AppError, ERROR_CODES, toSafeErrorPayload, type ErrorCode } from "@/infrastructure/errors";
import type { Logger } from "@/infrastructure/logger";
import { validateWithSchema } from "@/validation/common";
import { PermissionManager } from "./permission-manager";
import { ToolRegistry } from "./tool-registry";
import {
  buildRedactedArgsSummary,
  buildSafeResultSummary,
  type AgentCapability,
  type ToolFailure,
  type ToolResult,
  type TrustedToolContext,
} from "./types";

export interface ToolExecutionEngineDependencies {
  readonly registry: ToolRegistry;
  readonly permissionManager: PermissionManager;
  readonly logger?: Logger;
}

export interface ExecuteToolParams {
  readonly toolId: string;
  readonly rawInput: unknown;
  readonly agentPermissions: ReadonlySet<AgentCapability>;
  readonly context: TrustedToolContext;
}

function mapFailureCodeAndMessage(err: unknown): {
  readonly code: ErrorCode;
  readonly message: string;
} {
  if (err instanceof AppError) {
    const safe = toSafeErrorPayload(err);
    return {
      code: safe.error.code,
      message: safe.error.message,
    };
  }
  return {
    code: ERROR_CODES.TOOL_FAILED,
    message: "Tool execution failed due to an unexpected error.",
  };
}

/**
 * Central non-bypassable tool execution pipeline enforcing:
 * Registry -> PermissionManager -> Strict Zod Validation -> Server Context -> Service Adapter -> Safe Result + Trace.
 */
export class ToolExecutionEngine {
  private readonly registry: ToolRegistry;
  private readonly permissionManager: PermissionManager;
  private readonly logger: Logger | undefined;

  constructor(deps: ToolExecutionEngineDependencies) {
    this.registry = deps.registry;
    this.permissionManager = deps.permissionManager;
    this.logger = deps.logger;
  }

  private async safeRecordTrace(
    context: TrustedToolContext,
    entry: {
      readonly toolId: string;
      readonly toolVersion: number;
      readonly status: "COMPLETED" | "FAILED";
      readonly redactedArgsSummary: Record<string, unknown>;
      readonly resultSummary?: Record<string, unknown> | null;
      readonly errorCode?: string | null;
      readonly durationMs: number;
    },
  ): Promise<void> {
    if (context.runId === null || context.executionTracePort === undefined) {
      return;
    }
    try {
      await context.executionTracePort.recordToolStep({
        ownerId: context.ownerId,
        runId: context.runId,
        agentId: context.agentId,
        agentVersion: context.agentVersion,
        toolId: entry.toolId,
        toolVersion: String(entry.toolVersion),
        stepIndex: context.stepIndex,
        status: entry.status,
        redactedArgsSummary: entry.redactedArgsSummary,
        resultSummary: entry.resultSummary ?? null,
        errorCode: entry.errorCode ?? null,
        durationMs: entry.durationMs,
      });
    } catch (traceErr) {
      this.logger?.warn("agent.tool_trace_failed", {
        runId: context.runId,
        toolId: entry.toolId,
        error: traceErr instanceof Error ? traceErr.message : "Trace error",
      });
    }
  }

  private emitLifecycle(
    context: TrustedToolContext,
    eventType: "tool.started" | "tool.completed" | "tool.failed",
    toolId: string,
    toolVersion: number,
    summary: string,
    extra?: { readonly ok?: boolean; readonly errorCode?: ErrorCode; readonly durationMs?: number },
  ): void {
    context.onLifecycleEvent?.({
      eventType,
      agentId: context.agentId,
      toolId,
      toolVersion,
      stepIndex: context.stepIndex,
      ok: extra?.ok,
      errorCode: extra?.errorCode,
      durationMs: extra?.durationMs,
      summary,
    });
  }

  async execute(params: ExecuteToolParams): Promise<ToolResult<unknown>> {
    const startMs = Date.now();
    const { toolId, rawInput, agentPermissions, context } = params;
    const redactedArgs = buildRedactedArgsSummary(rawInput);

    const tool = this.registry.getById(toolId);
    if (tool === undefined) {
      const durationMs = Math.max(0, Date.now() - startMs);
      const failure: ToolFailure = {
        ok: false,
        error: {
          code: ERROR_CODES.FORBIDDEN,
          message: `Tool "${toolId}" is not registered.`,
          retryable: false,
        },
      };
      this.emitLifecycle(
        context,
        "tool.failed",
        toolId,
        1,
        `Denied unregistered tool "${toolId}".`,
        {
          ok: false,
          errorCode: ERROR_CODES.FORBIDDEN,
          durationMs,
        },
      );
      await this.safeRecordTrace(context, {
        toolId,
        toolVersion: 1,
        status: "FAILED",
        redactedArgsSummary: redactedArgs,
        errorCode: ERROR_CODES.FORBIDDEN,
        durationMs,
      });
      return failure;
    }

    const permissionCheck = this.permissionManager.checkToolAccess({
      agentId: context.agentId,
      agentPermissions,
      requestPermissions: context.grantedPermissions,
      tool,
    });
    if (!permissionCheck.allowed) {
      const durationMs = Math.max(0, Date.now() - startMs);
      const failure: ToolFailure = {
        ok: false,
        error: {
          code: ERROR_CODES.FORBIDDEN,
          message: permissionCheck.reason ?? "Permission denied for requested tool.",
          retryable: false,
        },
      };
      this.emitLifecycle(context, "tool.failed", tool.id, tool.version, failure.error.message, {
        ok: false,
        errorCode: ERROR_CODES.FORBIDDEN,
        durationMs,
      });
      await this.safeRecordTrace(context, {
        toolId: tool.id,
        toolVersion: tool.version,
        status: "FAILED",
        redactedArgsSummary: redactedArgs,
        errorCode: ERROR_CODES.FORBIDDEN,
        durationMs,
      });
      return failure;
    }

    const validation = validateWithSchema(tool.inputSchema, rawInput);
    if (!validation.ok) {
      const durationMs = Math.max(0, Date.now() - startMs);
      const issueSummary = validation.issues
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join("; ");
      const failure: ToolFailure = {
        ok: false,
        error: {
          code: ERROR_CODES.VALIDATION_ERROR,
          message: `Invalid arguments for tool "${tool.id}": ${issueSummary}`,
          retryable: false,
        },
      };
      this.emitLifecycle(
        context,
        "tool.failed",
        tool.id,
        tool.version,
        `Rejected invalid arguments for "${tool.id}".`,
        { ok: false, errorCode: ERROR_CODES.VALIDATION_ERROR, durationMs },
      );
      await this.safeRecordTrace(context, {
        toolId: tool.id,
        toolVersion: tool.version,
        status: "FAILED",
        redactedArgsSummary: redactedArgs,
        errorCode: ERROR_CODES.VALIDATION_ERROR,
        durationMs,
      });
      return failure;
    }

    this.emitLifecycle(context, "tool.started", tool.id, tool.version, `Executing "${tool.id}".`);

    try {
      const data = await tool.execute(validation.data, context);
      const durationMs = Math.max(0, Date.now() - startMs);
      const safeSummary = buildSafeResultSummary(tool.id, data);

      await this.safeRecordTrace(context, {
        toolId: tool.id,
        toolVersion: tool.version,
        status: "COMPLETED",
        redactedArgsSummary: redactedArgs,
        resultSummary: safeSummary,
        durationMs,
      });

      this.emitLifecycle(
        context,
        "tool.completed",
        tool.id,
        tool.version,
        `Completed "${tool.id}".`,
        {
          ok: true,
          durationMs,
        },
      );

      this.logger?.info("agent.tool_executed", {
        ownerId: context.ownerId,
        runId: context.runId,
        agentId: context.agentId,
        toolId: tool.id,
        durationMs,
      });

      return {
        ok: true,
        data,
        meta: {
          requestId: context.requestId,
          durationMs,
        },
      };
    } catch (err) {
      const durationMs = Math.max(0, Date.now() - startMs);
      const mapped = mapFailureCodeAndMessage(err);
      // Never mark mutating or destructive tools automatically retryable after ambiguous failures
      const retryable = !tool.isMutating && mapped.code === ERROR_CODES.MODEL_UNAVAILABLE;

      await this.safeRecordTrace(context, {
        toolId: tool.id,
        toolVersion: tool.version,
        status: "FAILED",
        redactedArgsSummary: redactedArgs,
        errorCode: mapped.code,
        durationMs,
      });

      this.emitLifecycle(
        context,
        "tool.failed",
        tool.id,
        tool.version,
        `Tool "${tool.id}" failed (${mapped.code}).`,
        { ok: false, errorCode: mapped.code, durationMs },
      );

      this.logger?.warn("agent.tool_failed", {
        ownerId: context.ownerId,
        runId: context.runId,
        agentId: context.agentId,
        toolId: tool.id,
        errorCode: mapped.code,
        durationMs,
      });

      return {
        ok: false,
        error: {
          code: mapped.code,
          message: mapped.message,
          retryable,
        },
      };
    }
  }
}

export function createToolExecutionEngine(
  deps: ToolExecutionEngineDependencies,
): ToolExecutionEngine {
  return new ToolExecutionEngine(deps);
}
