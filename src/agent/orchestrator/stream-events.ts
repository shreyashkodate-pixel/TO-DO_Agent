import type { UIMessage, UIMessageChunk } from "ai";
import type { ToolLifecycleHookEvent } from "@/agent/tools/types";
import {
  agentActivityEventDataSchema,
  DEFAULT_AGENT_EVENT_SCHEMA_VERSION,
  toolLifecycleEventDataSchema,
  type AgentActivityEventData,
  type ToolLifecycleEventData,
} from "@/validation/agent";

export interface AppMessageMetadata {
  readonly runId: string;
  readonly conversationId: string;
  readonly requestId: string;
}

export type AppUIDataTypes = {
  "agent-activity": AgentActivityEventData;
  "tool-lifecycle": ToolLifecycleEventData;
};

export type AppUIMessage = UIMessage<AppMessageMetadata, AppUIDataTypes>;
export type AppUIMessageChunk = UIMessageChunk<AppMessageMetadata, AppUIDataTypes>;

/**
 * Generates validated, monotonically sequenced Layer-2 (agent-activity) and Layer-3 (tool-lifecycle) UI chunks.
 */
export class StreamEventSequencer {
  private readonly runId: string;
  private readonly nowIso: () => string;
  private sequence = 0;

  constructor(runId: string, nowIso: () => string) {
    this.runId = runId;
    this.nowIso = nowIso;
  }

  private nextSequence(): number {
    this.sequence += 1;
    return this.sequence;
  }

  buildAgentActivityChunk(params: {
    readonly eventType: AgentActivityEventData["eventType"];
    readonly agentId: string;
    readonly agentVersion: string;
    readonly stepIndex: number;
    readonly summary: string;
  }): { readonly type: "data-agent-activity"; readonly data: AgentActivityEventData } {
    const validated = agentActivityEventDataSchema.parse({
      schemaVersion: DEFAULT_AGENT_EVENT_SCHEMA_VERSION,
      eventType: params.eventType,
      runId: this.runId,
      sequence: this.nextSequence(),
      timestamp: this.nowIso(),
      agentId: params.agentId,
      agentVersion: params.agentVersion,
      stepIndex: params.stepIndex,
      summary: params.summary,
    });
    return {
      type: "data-agent-activity",
      data: validated,
    };
  }

  buildToolLifecycleChunk(event: ToolLifecycleHookEvent): {
    readonly type: "data-tool-lifecycle";
    readonly data: ToolLifecycleEventData;
  } {
    const validated = toolLifecycleEventDataSchema.parse({
      schemaVersion: DEFAULT_AGENT_EVENT_SCHEMA_VERSION,
      eventType: event.eventType,
      runId: this.runId,
      sequence: this.nextSequence(),
      timestamp: this.nowIso(),
      agentId: event.agentId,
      toolId: event.toolId,
      toolVersion: event.toolVersion,
      stepIndex: event.stepIndex,
      ok: event.ok,
      errorCode: event.errorCode,
      durationMs: event.durationMs,
      summary: event.summary,
    });
    return {
      type: "data-tool-lifecycle",
      data: validated,
    };
  }
}
