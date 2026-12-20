import fs from "node:fs";
import path from "node:path";
import { resolveMigrationDatabaseUrl, resolveTestDatabaseConfig } from "@/infrastructure/env";
import { createPostgresClient, type PostgresClientHandle } from "@/repositories/drizzle/client";

const WORKSPACE_ROOT = path.resolve(__dirname, "../..");
const DEFAULT_SUPABASE_CA_PATH = path.join(WORKSPACE_ROOT, "certs/prod-ca-2021.crt");
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);

export interface PgTestClients {
  readonly migratorClient: PostgresClientHandle;
  readonly adminClient: PostgresClientHandle;
  readonly runtimeClient: PostgresClientHandle;
  readonly migrationUrl: string;
  readonly runtimeConnectionString: string;
  readonly isLoopback: boolean;
  closeAll(): Promise<void>;
}

export function isLoopbackPostgresUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function resolveTestSslOptions(
  rawUrl: string,
  configuredCaCertPath?: string,
): { readonly ssl?: boolean; readonly sslCaCertPath?: string } {
  let sslMode: string | null = null;
  try {
    sslMode = new URL(rawUrl).searchParams.get("sslmode")?.trim().toLowerCase() ?? null;
  } catch {
    sslMode = null;
  }

  if (
    sslMode === "disable" ||
    (isLoopbackPostgresUrl(rawUrl) && sslMode !== "require" && sslMode !== "verify-full")
  ) {
    return { ssl: false };
  }

  const resolvedCaPath =
    configuredCaCertPath ??
    (fs.existsSync(DEFAULT_SUPABASE_CA_PATH) ? DEFAULT_SUPABASE_CA_PATH : undefined);

  return resolvedCaPath !== undefined ? { sslCaCertPath: resolvedCaPath } : {};
}

/**
 * Creates isolated migrator & runtime PostgreSQL test clients while honoring
 * loopback / sslmode=disable and preserving strict CA-verified TLS for remote hosts.
 */
export function createPgTestClients(
  options: {
    readonly env?: NodeJS.ProcessEnv;
    readonly maxPoolSize?: number;
  } = {},
): PgTestClients {
  const env = options.env ?? process.env;
  const maxPoolSize = options.maxPoolSize ?? 2;
  const migrationUrl = resolveMigrationDatabaseUrl(env, "test");
  const runtimeConfig = resolveTestDatabaseConfig(env);

  const migratorSsl = resolveTestSslOptions(migrationUrl, runtimeConfig.sslCaCertPath);
  const runtimeSsl = resolveTestSslOptions(
    runtimeConfig.connectionString,
    runtimeConfig.sslCaCertPath,
  );

  const migratorClient = createPostgresClient({
    config: {
      ...runtimeConfig,
      connectionString: migrationUrl,
      maxPoolSize,
      ...(migratorSsl.sslCaCertPath !== undefined
        ? { sslCaCertPath: migratorSsl.sslCaCertPath }
        : {}),
    },
    ...(migratorSsl.ssl !== undefined ? { ssl: migratorSsl.ssl } : {}),
  });

  const runtimeClient = createPostgresClient({
    config: {
      ...runtimeConfig,
      maxPoolSize,
      ...(runtimeSsl.sslCaCertPath !== undefined
        ? { sslCaCertPath: runtimeSsl.sslCaCertPath }
        : {}),
    },
    ...(runtimeSsl.ssl !== undefined ? { ssl: runtimeSsl.ssl } : {}),
  });

  const rawAdminUrl = env.DATABASE_TEST_ADMIN_URL?.trim();
  let adminClient: PostgresClientHandle = migratorClient;
  if (rawAdminUrl !== undefined && rawAdminUrl.length > 0) {
    if (!isLoopbackPostgresUrl(rawAdminUrl)) {
      throw new Error(
        "Refusing to use DATABASE_TEST_ADMIN_URL pointing to a non-loopback host. Admin test connections are restricted to isolated loopback PostgreSQL instances.",
      );
    }
    const adminSsl = resolveTestSslOptions(rawAdminUrl);
    adminClient = createPostgresClient({
      config: {
        ...runtimeConfig,
        connectionString: rawAdminUrl,
        maxPoolSize,
        ...(adminSsl.sslCaCertPath !== undefined ? { sslCaCertPath: adminSsl.sslCaCertPath } : {}),
      },
      ...(adminSsl.ssl !== undefined ? { ssl: adminSsl.ssl } : {}),
    });
  }

  return {
    migratorClient,
    adminClient,
    runtimeClient,
    migrationUrl,
    runtimeConnectionString: runtimeConfig.connectionString,
    isLoopback:
      isLoopbackPostgresUrl(migrationUrl) && isLoopbackPostgresUrl(runtimeConfig.connectionString),
    async closeAll() {
      const handles = new Set<PostgresClientHandle>([migratorClient, adminClient, runtimeClient]);
      await Promise.allSettled([...handles].map((handle) => handle.close()));
    },
  };
}
