/**
 * Transaction boundary contract guaranteeing atomic multi-repository commit or rollback.
 */
export interface UnitOfWork {
  runInTransaction<T>(work: () => Promise<T>): Promise<T>;
}
