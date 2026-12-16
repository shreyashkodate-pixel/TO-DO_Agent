import type { OwnerId } from "@/domain/ids";
import type { PostgresClientHandle, PostgresPoolClientLike, PostgresPoolLike } from "./client";
import { DrizzleUnitOfWork, type DrizzleUnitOfWorkHooks } from "./drizzle-unit-of-work";
import type { DrizzleDb } from "./pg-helpers";

export {
  extractPgField,
  isPostgresConnectionError,
  isValidUuid,
  mapDomainErrorToAppError,
  mapPostgresErrorToAppError,
  redactTraceRecord,
  toNullableUtcIso,
  toUtcIso,
  type DrizzleDb,
} from "./pg-helpers";

/**
 * Owner-scoped PostgreSQL/Drizzle executor backed by DrizzleUnitOfWork (WP-2F),
 * preserving `withOwner` / `runTransaction` while enforcing `app_runtime` (`NOBYPASSRLS`)
 * and `app.current_owner_id` RLS scoping across nested savepoints and standalone queries.
 */
export class PostgresOwnerScope {
  readonly unitOfWork: DrizzleUnitOfWork;

  constructor(source: PostgresPoolLike | PostgresClientHandle, hooks?: DrizzleUnitOfWorkHooks) {
    this.unitOfWork = new DrizzleUnitOfWork(source, hooks);
  }

  async withOwner<T>(
    ownerId: OwnerId,
    work: (db: DrizzleDb, validOwnerId: OwnerId, client: PostgresPoolClientLike) => Promise<T>,
  ): Promise<T> {
    return this.unitOfWork.withOwnerScope(ownerId, work);
  }

  async runTransaction<T>(work: () => Promise<T>): Promise<T> {
    return this.unitOfWork.runInTransaction(work);
  }
}
