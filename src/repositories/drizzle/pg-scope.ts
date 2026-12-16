import { AsyncLocalStorage } from "node:async_hooks";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { asOwnerId, DomainInvariantError, type OwnerId } from "@/domain/ids";
import {
  AppError,
  ConflictError,
  ForbiddenError,
  ModelUnavailableError,
  NotFoundError,
  ValidationError,
} from "@/infrastructure/errors";
import type { PostgresClientHandle, PostgresPoolClientLike, PostgresPoolLike } from "./client";
import { drizzleSchema, type DrizzleSchema } from "./schema";

export type DrizzleDb = NodePgDatabase<DrizzleSchema>;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SENSITIVE_KEY_TOKENS = new Set([
  "secret",
  "secrets",
  "token",
  "password",
  "passwd",
  "pwd",
  "authorization",
  "cookie",
  "cookies",
  "connectionstring",
  "databaseurl",
  "databasedirecturl",
  "databaseurltest",
  "databasedirecturltest",
  "credential",
  "credentials",
  "privatekey",
  "passphrase",
  "apikey",
  "key",
]);

/**
 * Checks strict 8-4-4-4-12 UUID formatting so non-UUID lookups fail cleanly as not-found instead of PG 22P02.
 */
export function isValidUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value);
}

/**
 * Formats database timestamp values (Date or ISO string) into canonical UTC ISO-8601 strings.
 */
export function toUtcIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/**
 * Formats nullable database timestamp values into canonical UTC ISO-8601 strings or null.
 */
export function toNullableUtcIso(value: Date | string | null): string | null {
  return value === null ? null : toUtcIso(value);
}

/**
 * Translates DomainInvariantError instances into Phase 1 application errors.
 */
export function mapDomainErrorToAppError(err: unknown): never {
  if (err instanceof DomainInvariantError) {
    if (err.code === "CONFLICT") {
      throw new ConflictError(err.message, err.details, err);
    }
    throw new ValidationError(err.message, err.details, err);
  }
  throw err;
}

function extractPgField(err: unknown, field: "code" | "constraint"): string | undefined {
  if (typeof err === "object" && err !== null && field in err) {
    const val = (err as Record<string, unknown>)[field];
    if (typeof val === "string" && val.length > 0) {
      return val;
    }
  }
  if (typeof err === "object" && err !== null && "cause" in err) {
    return extractPgField((err as { cause?: unknown }).cause, field);
  }
  return undefined;
}

/**
 * Maps PostgreSQL and driver failures to sanitized Phase 1 application errors without leaking SQL or URIs.
 */
export function mapPostgresErrorToAppError(err: unknown): never {
  if (err instanceof AppError) {
    throw err;
  }
  if (err instanceof DomainInvariantError) {
    mapDomainErrorToAppError(err);
  }

  const code = extractPgField(err, "code");
  const constraint = extractPgField(err, "constraint") ?? "";

  if (code === "23503") {
    if (constraint.includes("parent")) {
      throw new NotFoundError("Parent task was not found.");
    }
    if (constraint.includes("conversation")) {
      throw new NotFoundError("Conversation was not found.");
    }
    if (constraint.includes("run")) {
      throw new NotFoundError("AgentRun for tool execution trace was not found.");
    }
    throw new NotFoundError("Referenced resource was not found.");
  }

  if (code === "23505") {
    throw new ConflictError("A conflicting record already exists.");
  }

  if (code === "23514") {
    if (constraint === "tasks_non_self_parent_chk") {
      throw new ValidationError("A task cannot be its own parent.");
    }
    throw new ValidationError("Database check constraint rejected the operation.");
  }

  if (
    code === "23502" ||
    code === "22P02" ||
    code === "22003" ||
    code === "22007" ||
    code === "22008"
  ) {
    throw new ValidationError("Invalid database input or field value.");
  }

  if (code === "42501") {
    throw new ForbiddenError("Database row-level security denied the requested operation.");
  }

  if (code === "40001" || code === "40P01") {
    throw new ConflictError("Concurrent transaction conflict; please retry the operation.");
  }

  const isTransientOrConnectivity =
    code === "57014" ||
    code === "ECONNREFUSED" ||
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "ENOTFOUND" ||
    code === "SELF_SIGNED_CERT_IN_CHAIN" ||
    (code !== undefined && (code.startsWith("08") || code.startsWith("53")));

  if (isTransientOrConnectivity) {
    throw new ModelUnavailableError(
      "PostgreSQL database connection or query is temporarily unavailable.",
      code !== undefined ? { pgCode: code } : undefined,
      err,
    );
  }

  throw new ModelUnavailableError(
    "PostgreSQL persistence operation failed.",
    code !== undefined ? { pgCode: code } : undefined,
    err,
  );
}

function isSensitiveTraceKey(rawKey: string): boolean {
  const normalized = rawKey.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (
    normalized === "connectionstring" ||
    normalized === "databaseurl" ||
    normalized === "databasedirecturl" ||
    normalized === "databaseurltest" ||
    normalized === "databasedirecturltest" ||
    normalized === "apikey" ||
    normalized === "privatekey"
  ) {
    return true;
  }
  const tokens = rawKey
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return tokens.some((token) => SENSITIVE_KEY_TOKENS.has(token));
}

function redactTraceValue(value: unknown, seen = new WeakSet<object>(), depth = 0): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === "string") {
    return value.replace(/\bpostgres(?:ql)?:\/\/[^\s"'`]+/gi, "postgresql://[REDACTED]");
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (depth >= 8) {
    return "[Truncated]";
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactTraceValue(item, seen, depth + 1));
  }
  if (typeof value === "object") {
    if (seen.has(value)) {
      return "[Circular]";
    }
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = isSensitiveTraceKey(k) ? "[REDACTED]" : redactTraceValue(v, seen, depth + 1);
    }
    return out;
  }
  return String(value);
}

/**
 * Redacts credentials, tokens, keys, and PostgreSQL URIs before persisting JSONB trace payloads.
 */
export function redactTraceRecord(record: Record<string, unknown>): Record<string, unknown> {
  return redactTraceValue(record) as Record<string, unknown>;
}

interface ActiveScopeTransaction {
  boundOwnerId: OwnerId | null;
  client: PostgresPoolClientLike | null;
  db: DrizzleDb | null;
  inFlight: Promise<unknown>;
  broken: boolean;
  closed: boolean;
}

/**
 * Enforces transaction-local `app_runtime` role execution and `app.current_owner_id` RLS scoping
 * on every Drizzle repository operation, failing closed when owner identity or pool connectivity is invalid.
 */
export class PostgresOwnerScope {
  private readonly pool: PostgresPoolLike;
  private readonly txStorage = new AsyncLocalStorage<ActiveScopeTransaction>();

  constructor(source: PostgresPoolLike | PostgresClientHandle) {
    this.pool = "pool" in source ? source.pool : source;
  }

  /**
   * Executes repository work inside a transaction bound to `app_runtime` (`NOBYPASSRLS`) and `validOwnerId`.
   */
  async withOwner<T>(
    ownerId: OwnerId,
    work: (db: DrizzleDb, validOwnerId: OwnerId, client: PostgresPoolClientLike) => Promise<T>,
  ): Promise<T> {
    let validOwnerId: OwnerId;
    try {
      validOwnerId = asOwnerId(ownerId);
    } catch (err) {
      mapDomainErrorToAppError(err);
    }

    const activeTx = this.txStorage.getStore();
    if (activeTx !== undefined) {
      if (activeTx.closed) {
        throw new ConflictError("Active database transaction context is already closed.");
      }
      if (activeTx.boundOwnerId !== null && activeTx.boundOwnerId !== validOwnerId) {
        throw new ForbiddenError(
          "Cross-owner operation is forbidden within an active owner-scoped database transaction.",
        );
      }

      // Serialize operations on the shared ambient transaction connection to satisfy pg Client safety.
      const runSerialized = activeTx.inFlight
        .catch(() => undefined)
        .then(async () => {
          if (activeTx.closed) {
            throw new ConflictError("Active database transaction context closed before execution.");
          }
          if (activeTx.broken) {
            throw new ModelUnavailableError(
              "Active database transaction connection is broken and cannot continue.",
            );
          }

          if (activeTx.client === null || activeTx.db === null) {
            const client = await this.connectAndBeginOwnerTx(validOwnerId);
            activeTx.client = client;
            activeTx.db = drizzle(client as never, { schema: drizzleSchema });
            activeTx.boundOwnerId = validOwnerId;
          } else if (activeTx.boundOwnerId === null) {
            await this.applyOwnerSessionContext(activeTx.client, validOwnerId);
            activeTx.boundOwnerId = validOwnerId;
          }

          try {
            return await work(activeTx.db, validOwnerId, activeTx.client);
          } catch (err) {
            mapPostgresErrorToAppError(err);
          }
        });

      activeTx.inFlight = runSerialized;
      return runSerialized;
    }

    const client = await this.connectAndBeginOwnerTx(validOwnerId);
    const db = drizzle(client as never, { schema: drizzleSchema });
    let shouldDestroyClient = false;

    try {
      const result = await work(db, validOwnerId, client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
        shouldDestroyClient = true;
      }
      return mapPostgresErrorToAppError(err);
    } finally {
      client.release(shouldDestroyClient ? true : undefined);
    }
  }

  /**
   * Executes a multi-repository callback inside a single owner-scoped database transaction (WP-2E UoW bridge).
   */
  async runTransaction<T>(work: () => Promise<T>): Promise<T> {
    const existingTx = this.txStorage.getStore();
    if (existingTx !== undefined) {
      throw new ConflictError(
        "Nested UnitOfWork transactions require WP-2F savepoint frame management and are not supported in WP-2E.",
      );
    }

    const state: ActiveScopeTransaction = {
      boundOwnerId: null,
      client: null,
      db: null,
      inFlight: Promise.resolve(),
      broken: false,
      closed: false,
    };

    return this.txStorage.run(state, async () => {
      let primaryError: unknown;
      let hasPrimaryError = false;
      let result!: T;

      try {
        result = await work();
      } catch (err) {
        primaryError = err;
        hasPrimaryError = true;
      }

      state.closed = true;
      // Ensure any started transaction work drains before finalizing or destroying the client.
      await state.inFlight.catch(() => undefined);

      if (state.client !== null) {
        let shouldDestroy = state.broken;
        try {
          if (hasPrimaryError || state.broken) {
            await state.client.query("ROLLBACK");
          } else {
            await state.client.query("COMMIT");
          }
        } catch (finalizeErr) {
          shouldDestroy = true;
          if (!hasPrimaryError) {
            primaryError = finalizeErr;
            hasPrimaryError = true;
          }
        } finally {
          state.client.release(shouldDestroy ? true : undefined);
          state.client = null;
          state.db = null;
        }
      }

      if (hasPrimaryError) {
        mapPostgresErrorToAppError(primaryError);
      }

      return result;
    });
  }

  private async connectAndBeginOwnerTx(ownerId: OwnerId): Promise<PostgresPoolClientLike> {
    let client: PostgresPoolClientLike;
    try {
      client = await this.pool.connect();
    } catch (err) {
      mapPostgresErrorToAppError(err);
    }

    try {
      await client.query("BEGIN");
      await this.applyOwnerSessionContext(client, ownerId);
      return client;
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Ignore secondary rollback failure; client will be destroyed cleanly below.
      }
      client.release(true);
      mapPostgresErrorToAppError(err);
    }
  }

  private async applyOwnerSessionContext(
    client: PostgresPoolClientLike,
    ownerId: OwnerId,
  ): Promise<void> {
    await client.query(`SET LOCAL ROLE "app_runtime"`);
    await client.query(`SELECT set_config('app.current_owner_id', $1, true)`, [ownerId]);
  }
}
