import fs from "node:fs";
import path from "node:path";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig, type QueryResult, type QueryResultRow } from "pg";
import {
  DEFAULT_DB_CONNECT_TIMEOUT_MS,
  DEFAULT_DB_POOL_MAX,
  DEFAULT_DB_STATEMENT_TIMEOUT_MS,
  type RuntimeDatabaseConfig,
} from "@/infrastructure/env";
import { ConflictError, ModelUnavailableError, ValidationError } from "@/infrastructure/errors";
import type { Logger } from "@/infrastructure/logger";
import { drizzleSchema, type DrizzleSchema } from "./schema";

export const MIN_POSTGRES_VERSION_NUM = 150000;

export interface PostgresPoolClientLike {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: readonly unknown[],
  ): Promise<QueryResult<R>>;
  release(destroy?: boolean | Error): void;
}

export interface PostgresPoolLike {
  connect(): Promise<PostgresPoolClientLike>;
  end(): Promise<void>;
  on(event: "error", listener: (err: Error) => void): unknown;
}

export interface CreatePostgresClientOptions {
  readonly config: RuntimeDatabaseConfig;
  readonly ssl?: boolean | { readonly rejectUnauthorized: boolean; readonly ca?: string };
  readonly logger?: Logger;
  readonly poolFactory?: (poolConfig: PoolConfig) => PostgresPoolLike;
}

export interface DatabaseHealthResult {
  readonly ok: true;
  readonly latencyMs: number;
  readonly serverVersionNum: number;
}

export interface PostgresClientHandle {
  readonly pool: PostgresPoolLike;
  readonly db: NodePgDatabase<DrizzleSchema>;
  isClosed(): boolean;
  checkHealth(): Promise<DatabaseHealthResult>;
  assertPostgresVersion(minimumVersionNum?: number): Promise<number>;
  close(): Promise<void>;
}

function validateDatabaseConnectionString(rawUrl: string): URL {
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) {
    throw new ValidationError("Database connection string must be a non-empty string.");
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ValidationError(
      "Database connection string must be a valid postgresql:// or postgres:// URL.",
    );
  }

  if (
    (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") ||
    parsed.hostname.trim().length === 0 ||
    parsed.pathname.length <= 1
  ) {
    throw new ValidationError(
      "Database connection string must include a valid PostgreSQL scheme, host, and database name.",
    );
  }

  return parsed;
}

function readCaCertificateFile(certPath: string): string {
  const resolved = path.resolve(certPath);
  if (!fs.existsSync(resolved)) {
    throw new ValidationError("Configured PostgreSQL SSL CA certificate file does not exist.");
  }
  const pem = fs.readFileSync(resolved, "utf8").trim();
  if (pem.length === 0) {
    throw new ValidationError("Configured PostgreSQL SSL CA certificate file is empty.");
  }
  return pem;
}

function resolveSslOption(
  parsedUrl: URL,
  sslCaCertPath?: string,
  explicitSsl?: boolean | { readonly rejectUnauthorized: boolean; readonly ca?: string },
): PoolConfig["ssl"] {
  if (explicitSsl !== undefined) {
    if (typeof explicitSsl === "boolean") {
      return explicitSsl;
    }
    return explicitSsl.ca !== undefined
      ? { rejectUnauthorized: explicitSsl.rejectUnauthorized, ca: explicitSsl.ca }
      : { rejectUnauthorized: explicitSsl.rejectUnauthorized };
  }

  const sslMode = parsedUrl.searchParams.get("sslmode")?.trim().toLowerCase();
  const host = parsedUrl.hostname.toLowerCase();
  const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "::1";

  if (sslMode === "disable") {
    return false;
  }
  if (isLocalHost && sslMode !== "require" && sslMode !== "verify-full") {
    return false;
  }

  const urlRootCert = parsedUrl.searchParams.get("sslrootcert")?.trim();
  const effectiveCertPath =
    urlRootCert !== undefined && urlRootCert.length > 0 ? urlRootCert : sslCaCertPath;

  if (effectiveCertPath !== undefined) {
    return {
      rejectUnauthorized: true,
      ca: readCaCertificateFile(effectiveCertPath),
    };
  }

  return { rejectUnauthorized: true };
}

/**
 * Builds a bounded, TLS-aware pg.PoolConfig without exposing credentials in errors or logs.
 */
export function createPostgresPoolConfig(
  config: RuntimeDatabaseConfig,
  explicitSsl?: boolean | { readonly rejectUnauthorized: boolean; readonly ca?: string },
): PoolConfig {
  const parsedUrl = validateDatabaseConnectionString(config.connectionString);
  const resolvedSsl = resolveSslOption(parsedUrl, config.sslCaCertPath, explicitSsl);

  // Strip libpq SSL query params so pg-connection-string never clobbers our explicit PoolConfig.ssl.
  const sanitizedUrl = new URL(parsedUrl.toString());
  for (const sslParam of ["sslmode", "sslrootcert", "sslcert", "sslkey"]) {
    sanitizedUrl.searchParams.delete(sslParam);
  }

  const maxPoolSize = config.maxPoolSize ?? DEFAULT_DB_POOL_MAX;
  if (!Number.isInteger(maxPoolSize) || maxPoolSize < 1 || maxPoolSize > 100) {
    throw new ValidationError("maxPoolSize must be an integer between 1 and 100.");
  }

  const connectTimeoutMs = config.connectTimeoutMs ?? DEFAULT_DB_CONNECT_TIMEOUT_MS;
  if (!Number.isInteger(connectTimeoutMs) || connectTimeoutMs < 100 || connectTimeoutMs > 60_000) {
    throw new ValidationError("connectTimeoutMs must be an integer between 100 and 60000.");
  }

  const statementTimeoutMs = config.statementTimeoutMs ?? DEFAULT_DB_STATEMENT_TIMEOUT_MS;
  if (
    !Number.isInteger(statementTimeoutMs) ||
    statementTimeoutMs < 100 ||
    statementTimeoutMs > 120_000
  ) {
    throw new ValidationError("statementTimeoutMs must be an integer between 100 and 120000.");
  }

  return {
    connectionString: sanitizedUrl.toString(),
    max: maxPoolSize,
    connectionTimeoutMillis: connectTimeoutMs,
    query_timeout: statementTimeoutMs,
    statement_timeout: statementTimeoutMs,
    idleTimeoutMillis: 30_000,
    allowExitOnIdle: true,
    ssl: resolvedSsl,
  };
}

function extractSafePgErrorCode(err: unknown): string | undefined {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string" && /^[A-Za-z0-9_]{1,32}$/.test(code)) {
      return code;
    }
  }
  return undefined;
}

/**
 * Creates a bounded Drizzle + pg.Pool database foundation handle with health, version-gate, and clean shutdown support.
 */
export function createPostgresClient(options: CreatePostgresClientOptions): PostgresClientHandle {
  const poolConfig = createPostgresPoolConfig(options.config, options.ssl);
  const pool: PostgresPoolLike = options.poolFactory
    ? options.poolFactory(poolConfig)
    : (new Pool(poolConfig) as unknown as PostgresPoolLike);

  pool.on("error", (err) => {
    options.logger?.error("postgres.pool_error", {
      code: extractSafePgErrorCode(err),
      error: err,
    });
  });

  const db = drizzle(pool as unknown as Pool, { schema: drizzleSchema });

  let closed = false;
  let closePromise: Promise<void> | null = null;

  function assertOpen(): void {
    if (closed) {
      throw new ConflictError("PostgreSQL client pool is closed.");
    }
  }

  async function probeServerVersionAndSelectOne(): Promise<{
    readonly latencyMs: number;
    readonly serverVersionNum: number;
  }> {
    assertOpen();
    const startMs = Date.now();
    let client: PostgresPoolClientLike | null = null;
    let queryErrorOccurred = false;

    try {
      client = await pool.connect();
      const result = await client.query<{
        readonly ok: number;
        readonly server_version_num: number;
      }>("SELECT 1 AS ok, current_setting('server_version_num')::int AS server_version_num");

      const row = result.rows[0];
      if (
        row === undefined ||
        row.ok !== 1 ||
        typeof row.server_version_num !== "number" ||
        !Number.isInteger(row.server_version_num)
      ) {
        throw new ModelUnavailableError("PostgreSQL readiness probe returned an invalid response.");
      }

      return {
        latencyMs: Math.max(0, Date.now() - startMs),
        serverVersionNum: row.server_version_num,
      };
    } catch (err) {
      queryErrorOccurred = true;
      if (err instanceof ModelUnavailableError || err instanceof ConflictError) {
        throw err;
      }
      const pgCode = extractSafePgErrorCode(err);
      throw new ModelUnavailableError(
        "PostgreSQL database connection or readiness probe failed.",
        pgCode !== undefined ? { pgCode } : undefined,
        err,
      );
    } finally {
      if (client !== null) {
        client.release(queryErrorOccurred);
      }
    }
  }

  return {
    pool,
    db,
    isClosed: () => closed,
    async checkHealth(): Promise<DatabaseHealthResult> {
      const { latencyMs, serverVersionNum } = await probeServerVersionAndSelectOne();
      return {
        ok: true,
        latencyMs,
        serverVersionNum,
      };
    },
    async assertPostgresVersion(minimumVersionNum = MIN_POSTGRES_VERSION_NUM): Promise<number> {
      if (!Number.isInteger(minimumVersionNum) || minimumVersionNum < 100000) {
        throw new ValidationError("minimumVersionNum must be a valid PostgreSQL version number.");
      }
      const { serverVersionNum } = await probeServerVersionAndSelectOne();
      if (serverVersionNum < minimumVersionNum) {
        throw new ModelUnavailableError(
          `PostgreSQL version ${serverVersionNum} does not meet minimum requirement (${minimumVersionNum}).`,
          { serverVersionNum, minimumVersionNum },
        );
      }
      return serverVersionNum;
    },
    async close(): Promise<void> {
      closed = true;
      if (closePromise === null) {
        closePromise = pool.end();
      }
      await closePromise;
    },
  };
}
