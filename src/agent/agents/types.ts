import type { ModelPurpose } from "@/agent/models/types";
import type { AgentCapability, AgentRoleId } from "@/agent/tools/types";

export type AgentCapabilityStatus =
  | "P0_ACTIVE"
  | "P0_READ_PROPOSAL"
  | "P0_READ_AND_SCOPED_PRIORITY"
  | "P0_ADVISORY_STUB"
  | "P0_READ_ONLY"
  | "DEFERRED_P1"
  | "BLOCKED_OPEN_DECISION";

export interface AgentDefinition {
  readonly id: AgentRoleId;
  readonly version: string;
  readonly name: string;
  readonly purpose: string;
  readonly capabilityStatus: AgentCapabilityStatus;
  readonly modelPurpose: ModelPurpose;
  readonly systemInstructions: string;
  readonly grantedPermissions: ReadonlySet<AgentCapability>;
  readonly allowedToolIds: readonly string[];
  readonly canDelegate: boolean;
  readonly deferredStubMessage?: string;
  readonly maxStepsPerRun: number;
}
