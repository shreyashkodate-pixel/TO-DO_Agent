import {
  createDefaultOrchestratorRuntime,
  type DefaultOrchestratorRuntime,
  type DefaultOrchestratorRuntimeDependencies,
} from "@/agent/orchestrator/default-orchestrator";
import type { IdentityResolver } from "@/domain/identity";
import { getEnv, type AppEnv } from "@/infrastructure/env";
import { FailClosedIdentityResolver } from "@/infrastructure/identity-resolver";
import { createLogger, type Logger } from "@/infrastructure/logger";
import {
  createInMemoryServicesRuntime,
  type InMemoryServicesRuntime,
} from "@/services/in-memory-runtime";
import type { ServiceClock } from "@/services/service-context";

export interface ApiRuntime {
  readonly env: AppEnv;
  readonly logger: Logger;
  readonly services: InMemoryServicesRuntime;
  readonly orchestratorRuntime: DefaultOrchestratorRuntime;
  readonly identityResolver: IdentityResolver;
}

export interface CreateApiRuntimeOptions {
  readonly env?: AppEnv;
  readonly clock?: ServiceClock;
  readonly logger?: Logger;
  readonly identityResolver?: IdentityResolver;
  readonly orchestratorOverrides?: Partial<
    Omit<
      DefaultOrchestratorRuntimeDependencies,
      "taskToolsDeps" | "conversationHistoryPort" | "executionTracePort" | "env"
    >
  >;
}

/**
 * Builds an isolated, deterministic WP-1E API runtime container wired strictly through approved layers.
 */
export function createApiRuntime(options: CreateApiRuntimeOptions = {}): ApiRuntime {
  const env = options.env ?? getEnv();
  const logger =
    options.logger ??
    createLogger({
      level: env.logLevel,
      service: "to-do-api",
    });

  const services = createInMemoryServicesRuntime({
    env,
    clock: options.clock,
    logger,
  });

  const orchestratorRuntime = createDefaultOrchestratorRuntime({
    taskToolsDeps: {
      taskService: services.taskService,
      confirmationService: services.confirmationService,
    },
    conversationHistoryPort: services.conversationService,
    executionTracePort: services.executionTraceService,
    env,
    clock: services.clock,
    logger,
    ...options.orchestratorOverrides,
  });

  const identityResolver =
    options.identityResolver ??
    new FailClosedIdentityResolver({
      env,
      allowDevHeaderOverride: env.syntheticIdentityEnabled && env.effectiveEnv === "development",
    });

  return {
    env,
    logger,
    services,
    orchestratorRuntime,
    identityResolver,
  };
}

let activeRuntime: ApiRuntime | null = null;

/**
 * Returns the active API runtime container (or a deterministic test override when set).
 */
export function getApiRuntime(): ApiRuntime {
  if (activeRuntime === null) {
    activeRuntime = createApiRuntime();
  }
  return activeRuntime;
}

export function hasCustomApiRuntime(): boolean {
  return activeRuntime !== null;
}

export function setTestApiRuntime(runtime: ApiRuntime | null): void {
  activeRuntime = runtime;
}

export function resetApiRuntime(): void {
  activeRuntime = null;
}
