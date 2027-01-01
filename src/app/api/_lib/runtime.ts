import {
  createDefaultOrchestratorRuntime,
  type DefaultOrchestratorRuntime,
  type DefaultOrchestratorRuntimeDependencies,
} from "@/agent/orchestrator/default-orchestrator";
import type { IdentityResolver } from "@/domain/identity";
import { getEnv, type AppEnv } from "@/infrastructure/env";
import {
  FailClosedIdentityResolver,
  SessionIdentityResolver,
} from "@/infrastructure/identity-resolver";
import { createLogger, type Logger } from "@/infrastructure/logger";
import { getSharedRateLimiter, type RateLimiter } from "@/infrastructure/rate-limiter";
import type { ServiceClock } from "@/services/service-context";
import { createServicesRuntime, type ServicesRuntime } from "@/services/storage-runtime";

export interface ApiRuntime {
  readonly env: AppEnv;
  readonly logger: Logger;
  readonly services: ServicesRuntime;
  readonly orchestratorRuntime: DefaultOrchestratorRuntime;
  readonly identityResolver: IdentityResolver;
  readonly rateLimiter: RateLimiter;
}

export interface CreateApiRuntimeOptions {
  readonly env?: AppEnv;
  readonly clock?: ServiceClock;
  readonly logger?: Logger;
  readonly identityResolver?: IdentityResolver;
  readonly services?: ServicesRuntime;
  readonly rateLimiter?: RateLimiter;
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

  const services =
    options.services ??
    createServicesRuntime({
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
    (env.identityMode === "session"
      ? new SessionIdentityResolver({
          cookieName: env.authCookieName,
          resolveSessionUserId: async (token) => {
            const user = await services.authService.resolveUserBySessionToken(token);
            return user?.id ?? null;
          },
        })
      : new FailClosedIdentityResolver({
          env,
          allowDevHeaderOverride:
            env.syntheticIdentityEnabled && env.effectiveEnv === "development",
        }));

  const rateLimiter = options.rateLimiter ?? getSharedRateLimiter();

  return {
    env,
    logger,
    services,
    orchestratorRuntime,
    identityResolver,
    rateLimiter,
  };
}

const API_RUNTIME_SYMBOL = Symbol.for("karya.sharedApiRuntime");

type GlobalWithApiRuntime = typeof globalThis & {
  [API_RUNTIME_SYMBOL]?: ApiRuntime | null;
};

function getGlobalRuntimeSlot(): ApiRuntime | null {
  return (globalThis as GlobalWithApiRuntime)[API_RUNTIME_SYMBOL] ?? null;
}

function setGlobalRuntimeSlot(runtime: ApiRuntime | null): void {
  (globalThis as GlobalWithApiRuntime)[API_RUNTIME_SYMBOL] = runtime;
}

/**
 * Returns the active API runtime container (or a deterministic test override when set).
 * Stored on globalThis so separate Next.js route bundles in the same Node.js process
 * share one runtime container (critical for STORAGE_MODE=memory and pool reuse).
 */
export function getApiRuntime(): ApiRuntime {
  let active = getGlobalRuntimeSlot();
  if (active === null) {
    active = createApiRuntime();
    setGlobalRuntimeSlot(active);
  }
  return active;
}

export function hasCustomApiRuntime(): boolean {
  return getGlobalRuntimeSlot() !== null;
}

export function setTestApiRuntime(runtime: ApiRuntime | null): void {
  setGlobalRuntimeSlot(runtime);
}

export function resetApiRuntime(): void {
  const previous = getGlobalRuntimeSlot();
  setGlobalRuntimeSlot(null);
  if (previous !== null) {
    void previous.services.close().catch(() => undefined);
  }
}

/**
 * Awaits clean disposal of the active API runtime (including any owned PostgreSQL pool).
 */
export async function disposeApiRuntime(): Promise<void> {
  const previous = getGlobalRuntimeSlot();
  setGlobalRuntimeSlot(null);
  if (previous !== null) {
    await previous.services.close();
  }
}
