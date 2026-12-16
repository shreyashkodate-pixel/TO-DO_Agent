import { ForbiddenError } from "@/infrastructure/errors";
import type { AgentCapability, AgentRoleId, ToolDefinition } from "./types";

export interface PermissionCheckResult {
  readonly allowed: boolean;
  readonly reason?: string;
}

/**
 * Code-controlled least-privilege PermissionManager enforcing explicit agent capability grants.
 */
export class PermissionManager {
  checkToolAccess(params: {
    readonly agentId: AgentRoleId;
    readonly agentPermissions: ReadonlySet<AgentCapability>;
    readonly requestPermissions: ReadonlySet<AgentCapability>;
    readonly tool: Pick<ToolDefinition, "id" | "allowedAgents" | "requiredPermissions">;
  }): PermissionCheckResult {
    const { agentId, agentPermissions, requestPermissions, tool } = params;

    if (!tool.allowedAgents.includes(agentId)) {
      return {
        allowed: false,
        reason: `Agent "${agentId}" is not permitted to invoke tool "${tool.id}".`,
      };
    }

    for (const cap of tool.requiredPermissions) {
      if (!agentPermissions.has(cap)) {
        return {
          allowed: false,
          reason: `Agent "${agentId}" lacks capability "${cap}" required by "${tool.id}".`,
        };
      }
      if (!requestPermissions.has(cap)) {
        return {
          allowed: false,
          reason: `Request context does not grant capability "${cap}" required by "${tool.id}".`,
        };
      }
    }

    return { allowed: true };
  }

  assertToolAccess(params: {
    readonly agentId: AgentRoleId;
    readonly agentPermissions: ReadonlySet<AgentCapability>;
    readonly requestPermissions: ReadonlySet<AgentCapability>;
    readonly tool: Pick<ToolDefinition, "id" | "allowedAgents" | "requiredPermissions">;
  }): void {
    const result = this.checkToolAccess(params);
    if (!result.allowed) {
      throw new ForbiddenError(result.reason ?? "Tool execution denied by PermissionManager.");
    }
  }
}

export function createPermissionManager(): PermissionManager {
  return new PermissionManager();
}
