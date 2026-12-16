import { ConflictError } from "@/infrastructure/errors";
import { PermissionManager } from "./permission-manager";
import type { AgentCapability, AgentRoleId, ToolDefinition } from "./types";

/**
 * Immutable code-registered catalog of approved tools. Models cannot register or mutate tools at runtime.
 */
export class ToolRegistry {
  private readonly toolsById: ReadonlyMap<string, ToolDefinition>;

  constructor(tools: readonly ToolDefinition[]) {
    const map = new Map<string, ToolDefinition>();
    for (const tool of tools) {
      if (map.has(tool.id)) {
        throw new ConflictError(`Duplicate tool registration attempted for id "${tool.id}".`);
      }
      map.set(tool.id, tool);
    }
    this.toolsById = map;
  }

  getById(toolId: string): ToolDefinition | undefined {
    return this.toolsById.get(toolId);
  }

  listAll(): readonly ToolDefinition[] {
    return Array.from(this.toolsById.values());
  }

  listPermittedForAgent(params: {
    readonly agentId: AgentRoleId;
    readonly agentPermissions: ReadonlySet<AgentCapability>;
    readonly requestPermissions: ReadonlySet<AgentCapability>;
    readonly permissionManager: PermissionManager;
  }): readonly ToolDefinition[] {
    const permitted: ToolDefinition[] = [];
    for (const tool of this.toolsById.values()) {
      const check = params.permissionManager.checkToolAccess({
        agentId: params.agentId,
        agentPermissions: params.agentPermissions,
        requestPermissions: params.requestPermissions,
        tool,
      });
      if (check.allowed) {
        permitted.push(tool);
      }
    }
    return permitted;
  }
}

export function createToolRegistry(tools: readonly ToolDefinition[]): ToolRegistry {
  return new ToolRegistry(tools);
}
