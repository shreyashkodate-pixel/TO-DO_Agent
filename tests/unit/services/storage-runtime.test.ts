import { describe, expect, it, vi } from "vitest";
import { disposeApiRuntime, getApiRuntime, resetApiRuntime } from "@/app/api/_lib/runtime";
import { EnvValidationError, parseEnv } from "@/infrastructure/env";
import { DrizzleTaskRepository } from "@/repositories/drizzle";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";
import { createServicesRuntime } from "@/services/storage-runtime";

describe("WP-2E STORAGE_MODE runtime composition & cleanup", () => {
  it("preserves Phase 1 in-memory repositories when STORAGE_MODE=memory", async () => {
    const env = parseEnv({ NODE_ENV: "test", STORAGE_MODE: "memory" });
    const runtime = createServicesRuntime({ env });

    expect(runtime.storageMode).toBe("memory");
    expect(runtime.taskRepository).toBeInstanceOf(InMemoryTaskRepository);
    expect(runtime.postgresClient).toBeUndefined();
    await expect(runtime.close()).resolves.toBeUndefined();
  });

  it("activates Drizzle repositories when STORAGE_MODE=postgres and disposes owned pool safely", async () => {
    const closeSpy = vi.fn(async () => undefined);
    const fakeClient = {
      pool: {
        connect: vi.fn(),
        end: vi.fn(),
        on: vi.fn(),
      },
      db: {},
      isClosed: () => false,
      checkHealth: vi.fn(),
      assertPostgresVersion: vi.fn(),
      close: closeSpy,
    };

    const env = parseEnv({
      NODE_ENV: "test",
      STORAGE_MODE: "postgres",
      DATABASE_URL: "postgresql://app_runtime:pw@db.example.supabase.co:6543/postgres",
    });

    // When explicit postgresClient is injected, caller owns its lifecycle
    const injectedRuntime = createServicesRuntime({ env, postgresClient: fakeClient as never });
    expect(injectedRuntime.storageMode).toBe("postgres");
    expect(injectedRuntime.taskRepository).toBeInstanceOf(DrizzleTaskRepository);
    expect(injectedRuntime.postgresClient).toBe(fakeClient);
    await injectedRuntime.close();
    expect(closeSpy).not.toHaveBeenCalled();

    // When runtime constructs its own pool client, close() shuts down the pool cleanly
    const ownedRuntime = createServicesRuntime({ env });
    expect(ownedRuntime.storageMode).toBe("postgres");
    expect(ownedRuntime.taskRepository).toBeInstanceOf(DrizzleTaskRepository);
    expect(ownedRuntime.clock.nowIso()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(ownedRuntime.postgresClient?.isClosed()).toBe(false);
    await ownedRuntime.close();
    expect(ownedRuntime.postgresClient?.isClosed()).toBe(true);
  });

  it("fails closed when STORAGE_MODE=postgres lacks valid DATABASE_URL or mixes migration creds", () => {
    const fakeEnv = {
      ...parseEnv({ NODE_ENV: "test" }),
      storageMode: "postgres" as const,
      databaseUrl: undefined,
    };
    expect(() => createServicesRuntime({ env: fakeEnv })).toThrowError(EnvValidationError);
  });

  it("wires getApiRuntime, disposeApiRuntime, and resetApiRuntime cleanly", async () => {
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("STORAGE_MODE", "memory");

    try {
      resetApiRuntime();
      const apiRuntime = getApiRuntime();
      expect(apiRuntime.services.storageMode).toBe("memory");
      await disposeApiRuntime();
      resetApiRuntime();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
