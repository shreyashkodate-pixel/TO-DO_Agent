import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { ConflictError } from "@/infrastructure/errors";
import type { UnitOfWork } from "../unit-of-work";

export const TOMBSTONE = Symbol("TOMBSTONE");
export type Tombstone = typeof TOMBSTONE;

export type TableName =
  | "tasks"
  | "conversations"
  | "messages"
  | "pendingActions"
  | "agentRuns"
  | "toolExecutions"
  | "lists"
  | "tags"
  | "taskTags"
  | "stickyNotes";

export type TableKey = string;
export type FrameState = "ACTIVE" | "CLOSING" | "CLOSED";

export interface RootTxState {
  readonly txId: string;
  state: FrameState;
}

export interface CommittedLogEntry {
  readonly seq: number;
  readonly value: unknown | Tombstone;
}

export interface DeltaEntry {
  readonly opSeq: number;
  readonly value: unknown | Tombstone;
}

export interface PredicateWatch {
  readonly table: TableName;
  readonly predicate: (record: unknown) => boolean;
  readonly matchedIds: Set<string>;
  readonly baselineStoreSeq: number;
  readonly baselineCutoffs: Map<string, number>;
}

export interface TransactionFrame {
  readonly frameId: string;
  readonly depth: number;
  readonly parent: TransactionFrame | null;
  readonly root: RootTxState;
  state: FrameState;
  readonly storeSnapshotSeq: number;
  readonly ancestorCutoffs: Map<string, number>;
  localOpSeq: number;
  localCommitSeq: number;
  hadDanglingOpsAtClose: boolean;
  readonly inFlightOps: Set<Promise<unknown>>;
  readonly readSet: Set<TableKey>;
  readonly writeSet: Set<TableKey>;
  readonly predicateScans: PredicateWatch[];
  readonly committedLog: Map<TableKey, CommittedLogEntry[]>;
  readonly delta: Map<TableKey, DeltaEntry>;
}

export interface StoreCommitEntry {
  readonly commitSeq: number;
  readonly value: unknown | Tombstone;
}

interface StoreKeyHistory {
  readonly table: TableName;
  readonly id: string;
  readonly entries: StoreCommitEntry[];
}

export interface UnitOfWorkHooks {
  readonly onCleanupWarning?: (err: unknown) => void;
  readonly onPruneWarning?: (err: unknown) => void;
  readonly onFrameCreated?: (frame: TransactionFrame) => void;
  readonly beforeBeginRoot?: () => void;
  readonly beforeSettleInFlightOps?: (frame: TransactionFrame) => void | Promise<void>;
  readonly beforeRollbackFrame?: (frame: TransactionFrame) => void;
  readonly beforeDetectConflicts?: (frame: TransactionFrame) => void;
  readonly beforePruneHistory?: () => void;
}

/**
 * Deterministic FIFO async mutex serializing top-level transactions and non-transactional repository access.
 */
export class AsyncMutex {
  private locked = false;
  private readonly waiters: Array<() => void> = [];

  isLocked(): boolean {
    return this.locked;
  }

  async acquire(): Promise<() => void> {
    if (!this.locked) {
      this.locked = true;
      return this.createReleaseHandle();
    }

    await new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
    return this.createReleaseHandle();
  }

  private createReleaseHandle(): () => void {
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      const next = this.waiters.shift();
      if (next !== undefined) {
        next();
      } else {
        this.locked = false;
      }
    };
  }
}

export function makeTableKey(table: TableName, id: string): TableKey {
  return `${table}\u0000${id}`;
}

export function parseTableKey(tableKey: TableKey): { table: TableName; id: string } {
  const separatorIndex = tableKey.indexOf("\u0000");
  if (separatorIndex === -1) {
    throw new Error(`Invalid TableKey: ${tableKey}`);
  }
  return {
    table: tableKey.slice(0, separatorIndex) as TableName,
    id: tableKey.slice(separatorIndex + 1),
  };
}

function appendCommittedLog(
  log: Map<TableKey, CommittedLogEntry[]>,
  tableKey: TableKey,
  entry: CommittedLogEntry,
): void {
  const existing = log.get(tableKey);
  if (existing === undefined) {
    log.set(tableKey, [entry]);
  } else {
    existing.push(entry);
  }
}

function latestCommittedSeqInFrame(frame: TransactionFrame, tableKey: TableKey): number {
  const entries = frame.committedLog.get(tableKey);
  if (entries === undefined || entries.length === 0) {
    return 0;
  }
  return entries[entries.length - 1]!.seq;
}

function areAncestorsActive(frame: TransactionFrame | null): boolean {
  let cursor = frame;
  while (cursor !== null) {
    if (cursor.state !== "ACTIVE" || cursor.root.state !== "ACTIVE") {
      return false;
    }
    cursor = cursor.parent;
  }
  return true;
}

function assertAncestorChainActive(frame: TransactionFrame): void {
  if (!areAncestorsActive(frame)) {
    throw new ConflictError(
      "Transaction operation rejected because the transaction frame or an ancestor is CLOSING or CLOSED.",
    );
  }
}

function reanchorWatchExcludingFrame(
  watch: PredicateWatch,
  targetParent: TransactionFrame,
): PredicateWatch {
  const nextCutoffs = new Map(watch.baselineCutoffs);
  nextCutoffs.delete(targetParent.frameId);
  return {
    table: watch.table,
    predicate: watch.predicate,
    matchedIds: new Set(watch.matchedIds),
    baselineStoreSeq: watch.baselineStoreSeq,
    baselineCutoffs: nextCutoffs,
  };
}

/**
 * Shared in-memory MVCC backing store holding versioned table histories and the store-wide txMutex.
 */
export class InMemoryStore {
  readonly txMutex = new AsyncMutex();
  readonly txStorage = new AsyncLocalStorage<TransactionFrame>();
  committedSeq = 0;

  private readonly keyHistories = new Map<TableKey, StoreKeyHistory>();
  private readonly tableIds = new Map<TableName, Set<string>>();
  private readonly activeRootFrames = new Set<TransactionFrame>();
  private readonly defaultClock: () => string;
  private readonly hooks: UnitOfWorkHooks;

  constructor(options?: { readonly now?: () => string; readonly hooks?: UnitOfWorkHooks }) {
    this.defaultClock = options?.now ?? (() => new Date().toISOString());
    this.hooks = options?.hooks ?? {};
  }

  nowIso(): string {
    return this.defaultClock();
  }

  nextId(): string {
    return randomUUID();
  }

  getHooks(): UnitOfWorkHooks {
    return this.hooks;
  }

  getActiveFrame(): TransactionFrame | undefined {
    return this.txStorage.getStore();
  }

  getActiveDepth(): number {
    const active = this.txStorage.getStore();
    if (active === undefined || active.state === "CLOSED" || active.root.state === "CLOSED") {
      return 0;
    }
    return active.depth + 1;
  }

  registerActiveRoot(frame: TransactionFrame): void {
    this.activeRootFrames.add(frame);
  }

  unregisterActiveRoot(frame: TransactionFrame): void {
    this.activeRootFrames.delete(frame);
  }

  getActiveRootCount(): number {
    return this.activeRootFrames.size;
  }

  readCommittedAtOrBefore(tableKey: TableKey, snapshotSeq: number): unknown | Tombstone {
    const history = this.keyHistories.get(tableKey);
    if (history === undefined) {
      return TOMBSTONE;
    }
    for (let i = history.entries.length - 1; i >= 0; i--) {
      const entry = history.entries[i]!;
      if (entry.commitSeq <= snapshotSeq) {
        return entry.value;
      }
    }
    return TOMBSTONE;
  }

  latestCommitSeq(tableKey: TableKey): number {
    const history = this.keyHistories.get(tableKey);
    if (history === undefined || history.entries.length === 0) {
      return 0;
    }
    return history.entries[history.entries.length - 1]!.commitSeq;
  }

  latestStoreEntry(tableKey: TableKey): StoreCommitEntry | undefined {
    const history = this.keyHistories.get(tableKey);
    if (history === undefined || history.entries.length === 0) {
      return undefined;
    }
    return history.entries[history.entries.length - 1];
  }

  getKnownIdsForTable(table: TableName): ReadonlySet<string> {
    return this.tableIds.get(table) ?? new Set<string>();
  }

  applyCommittedWrite(tableKey: TableKey, value: unknown | Tombstone, commitSeq: number): void {
    const { table, id } = parseTableKey(tableKey);
    const clonedValue = value === TOMBSTONE ? TOMBSTONE : structuredClone(value);
    const existing = this.keyHistories.get(tableKey);
    if (existing === undefined) {
      this.keyHistories.set(tableKey, {
        table,
        id,
        entries: [{ commitSeq, value: clonedValue }],
      });
    } else {
      existing.entries.push({ commitSeq, value: clonedValue });
    }

    let idSet = this.tableIds.get(table);
    if (idSet === undefined) {
      idSet = new Set<string>();
      this.tableIds.set(table, idSet);
    }
    idSet.add(id);
  }

  /**
   * Prunes superseded MVCC history entries older than the oldest open root snapshot (best-effort GC).
   */
  pruneUnreferencedHistory(): void {
    this.hooks.beforePruneHistory?.();

    let minWatermark = this.committedSeq;
    for (const rootFrame of this.activeRootFrames) {
      if (rootFrame.storeSnapshotSeq < minWatermark) {
        minWatermark = rootFrame.storeSnapshotSeq;
      }
    }

    for (const [tableKey, history] of this.keyHistories.entries()) {
      const entries = history.entries;
      if (entries.length <= 1) {
        if (
          entries.length === 1 &&
          entries[0]!.value === TOMBSTONE &&
          this.activeRootFrames.size === 0
        ) {
          this.keyHistories.delete(tableKey);
          this.tableIds.get(history.table)?.delete(history.id);
        }
        continue;
      }

      let keepFromIndex = 0;
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i]!.commitSeq <= minWatermark) {
          keepFromIndex = i;
          break;
        }
      }

      if (keepFromIndex > 0) {
        entries.splice(0, keepFromIndex);
      }

      if (
        entries.length === 1 &&
        entries[0]!.value === TOMBSTONE &&
        this.activeRootFrames.size === 0
      ) {
        this.keyHistories.delete(tableKey);
        this.tableIds.get(history.table)?.delete(history.id);
      }
    }
  }

  /**
   * Executes a repository operation inside an active transaction frame (tracked in inFlightOps)
   * or under the store-wide txMutex when called non-transactionally.
   */
  executeScoped<T>(work: (ctx: StoreOperationContext) => T | Promise<T>): Promise<T> {
    const activeFrame = this.txStorage.getStore();
    if (activeFrame === undefined) {
      return this.executeNonTransactional(work);
    }

    assertAncestorChainActive(activeFrame);

    const run = async (): Promise<T> => {
      try {
        await Promise.resolve();
        await Promise.resolve();
        assertAncestorChainActive(activeFrame);
        const ctx = this.createFrameOperationContext(activeFrame);
        return await work(ctx);
      } finally {
        activeFrame.inFlightOps.delete(opPromise);
      }
    };
    const opPromise = run();
    activeFrame.inFlightOps.add(opPromise);
    return opPromise;
  }

  private async executeNonTransactional<T>(
    work: (ctx: StoreOperationContext) => T | Promise<T>,
  ): Promise<T> {
    const release = await this.txMutex.acquire();
    try {
      const pendingWrites: Array<{ tableKey: TableKey; value: unknown | Tombstone }> = [];
      const ctx: StoreOperationContext = {
        getRecord: <R>(table: TableName, id: string): R | null => {
          const tableKey = makeTableKey(table, id);
          for (let i = pendingWrites.length - 1; i >= 0; i--) {
            if (pendingWrites[i]!.tableKey === tableKey) {
              const v = pendingWrites[i]!.value;
              return v === TOMBSTONE ? null : (structuredClone(v) as R);
            }
          }
          const val = this.readCommittedAtOrBefore(tableKey, this.committedSeq);
          return val === TOMBSTONE ? null : (structuredClone(val) as R);
        },
        listRecords: <R>(table: TableName, predicate: (record: R) => boolean): R[] => {
          const results: R[] = [];
          const candidateIds = new Set<string>(this.getKnownIdsForTable(table));
          for (const pending of pendingWrites) {
            const parsed = parseTableKey(pending.tableKey);
            if (parsed.table === table) {
              candidateIds.add(parsed.id);
            }
          }
          for (const id of candidateIds) {
            const rec = ctx.getRecord<R>(table, id);
            if (rec !== null && predicate(rec)) {
              results.push(rec);
            }
          }
          return results;
        },
        setRecord: (table: TableName, id: string, value: unknown): void => {
          pendingWrites.push({ tableKey: makeTableKey(table, id), value: structuredClone(value) });
        },
        deleteRecord: (table: TableName, id: string): void => {
          pendingWrites.push({ tableKey: makeTableKey(table, id), value: TOMBSTONE });
        },
      };

      const result = await work(ctx);
      if (pendingWrites.length > 0) {
        const nextSeq = ++this.committedSeq;
        for (const write of pendingWrites) {
          this.applyCommittedWrite(write.tableKey, write.value, nextSeq);
        }
      }
      return result;
    } finally {
      this.pruneUnreferencedHistorySafe();
      release();
    }
  }

  private pruneUnreferencedHistorySafe(): void {
    try {
      this.pruneUnreferencedHistory();
    } catch (err) {
      try {
        this.hooks.onPruneWarning?.(err);
      } catch {
        // Diagnostic hooks must never throw out of finally
      }
    }
  }

  createFrameOperationContext(frame: TransactionFrame): StoreOperationContext {
    return {
      getRecord: <R>(table: TableName, id: string): R | null => {
        const val = this.readKeyInFrame(frame, makeTableKey(table, id), true);
        return val as R | null;
      },
      listRecords: <R>(table: TableName, predicate: (record: R) => boolean): R[] => {
        return this.listRecordsInFrame<R>(frame, table, predicate);
      },
      setRecord: (table: TableName, id: string, value: unknown): void => {
        this.writeKeyInFrame(frame, makeTableKey(table, id), value);
      },
      deleteRecord: (table: TableName, id: string): void => {
        this.writeKeyInFrame(frame, makeTableKey(table, id), TOMBSTONE);
      },
    };
  }

  readKeyInFrame(frame: TransactionFrame, tableKey: TableKey, recordRead: boolean): unknown | null {
    assertAncestorChainActive(frame);
    if (recordRead) {
      frame.readSet.add(tableKey);
    }

    const local = frame.delta.get(tableKey);
    if (local !== undefined) {
      return local.value === TOMBSTONE ? null : structuredClone(local.value);
    }

    let ancestor: TransactionFrame | null = frame.parent;
    while (ancestor !== null) {
      const cutoff = frame.ancestorCutoffs.get(ancestor.frameId);
      if (cutoff !== undefined) {
        const entries = ancestor.committedLog.get(tableKey);
        if (entries !== undefined) {
          for (let i = entries.length - 1; i >= 0; i--) {
            if (entries[i]!.seq <= cutoff) {
              const val = entries[i]!.value;
              return val === TOMBSTONE ? null : structuredClone(val);
            }
          }
        }
      }
      ancestor = ancestor.parent;
    }

    const baseVal = this.readCommittedAtOrBefore(tableKey, frame.storeSnapshotSeq);
    return baseVal === TOMBSTONE ? null : structuredClone(baseVal);
  }

  writeKeyInFrame(
    frame: TransactionFrame,
    tableKey: TableKey,
    nextValue: unknown | Tombstone,
  ): void {
    assertAncestorChainActive(frame);
    frame.writeSet.add(tableKey);
    const opSeq = ++frame.localOpSeq;
    const clonedForDelta = nextValue === TOMBSTONE ? TOMBSTONE : structuredClone(nextValue);
    frame.delta.set(tableKey, { opSeq, value: clonedForDelta });

    const frameSeq = ++frame.localCommitSeq;
    const clonedForLog = nextValue === TOMBSTONE ? TOMBSTONE : structuredClone(nextValue);
    appendCommittedLog(frame.committedLog, tableKey, { seq: frameSeq, value: clonedForLog });
  }

  listRecordsInFrame<R>(
    frame: TransactionFrame,
    table: TableName,
    predicate: (record: R) => boolean,
  ): R[] {
    assertAncestorChainActive(frame);

    const candidateIds = new Set<string>(this.getKnownIdsForTable(table));
    for (const tableKey of frame.delta.keys()) {
      const parsed = parseTableKey(tableKey);
      if (parsed.table === table) {
        candidateIds.add(parsed.id);
      }
    }
    let ancestor: TransactionFrame | null = frame.parent;
    while (ancestor !== null) {
      for (const tableKey of ancestor.committedLog.keys()) {
        const parsed = parseTableKey(tableKey);
        if (parsed.table === table) {
          candidateIds.add(parsed.id);
        }
      }
      ancestor = ancestor.parent;
    }

    const matchedIds = new Set<string>();
    const matchedRecords: R[] = [];
    for (const id of candidateIds) {
      const tableKey = makeTableKey(table, id);
      const record = this.readKeyInFrame(frame, tableKey, false) as R | null;
      if (record !== null && predicate(record)) {
        matchedIds.add(id);
        frame.readSet.add(tableKey);
        matchedRecords.push(record);
      }
    }

    frame.predicateScans.push({
      table,
      predicate: predicate as (record: unknown) => boolean,
      matchedIds,
      baselineStoreSeq: frame.storeSnapshotSeq,
      baselineCutoffs: new Map(frame.ancestorCutoffs),
    });

    return matchedRecords;
  }
}

export interface StoreOperationContext {
  getRecord<R>(table: TableName, id: string): R | null;
  listRecords<R>(table: TableName, predicate: (record: R) => boolean): R[];
  setRecord(table: TableName, id: string, value: unknown): void;
  deleteRecord(table: TableName, id: string): void;
}

/**
 * Deterministic in-memory UnitOfWork implementing hierarchical MVCC snapshots, PredicateWatch phantom detection,
 * and exception-safe two-phase cleanup (Review Findings C-1, C-6, C-9 through C-18).
 */
export class InMemoryUnitOfWork implements UnitOfWork {
  private readonly store: InMemoryStore;
  private readonly hooks: UnitOfWorkHooks;

  constructor(store: InMemoryStore, hooks?: UnitOfWorkHooks) {
    this.store = store;
    this.hooks = hooks ?? store.getHooks();
  }

  async runInTransaction<T>(work: () => Promise<T>): Promise<T> {
    const parentFrame = this.store.txStorage.getStore();
    if (parentFrame === undefined) {
      return this.commitRoot(work);
    }

    assertAncestorChainActive(parentFrame);
    const childFrame = this.beginTransaction(parentFrame);
    const nestedPromise = this.commitNested(childFrame, work);
    parentFrame.inFlightOps.add(nestedPromise);
    void nestedPromise.then(
      () => {
        parentFrame.inFlightOps.delete(nestedPromise);
      },
      () => {
        parentFrame.inFlightOps.delete(nestedPromise);
      },
    );
    return nestedPromise;
  }

  protected beginTransaction(parentFrame: TransactionFrame | null): TransactionFrame {
    if (parentFrame !== null) {
      assertAncestorChainActive(parentFrame);
      const ancestorCutoffs = new Map(parentFrame.ancestorCutoffs);
      ancestorCutoffs.set(parentFrame.frameId, parentFrame.localCommitSeq);
      const frame: TransactionFrame = {
        frameId: this.store.nextId(),
        depth: parentFrame.depth + 1,
        parent: parentFrame,
        root: parentFrame.root,
        state: "ACTIVE",
        storeSnapshotSeq: parentFrame.storeSnapshotSeq,
        ancestorCutoffs,
        localOpSeq: 0,
        localCommitSeq: 0,
        hadDanglingOpsAtClose: false,
        inFlightOps: new Set(),
        readSet: new Set(),
        writeSet: new Set(),
        predicateScans: [],
        committedLog: new Map(),
        delta: new Map(),
      };
      this.hooks.onFrameCreated?.(frame);
      return frame;
    }

    this.hooks.beforeBeginRoot?.();
    const frame: TransactionFrame = {
      frameId: this.store.nextId(),
      depth: 0,
      parent: null,
      root: { txId: this.store.nextId(), state: "ACTIVE" },
      state: "ACTIVE",
      storeSnapshotSeq: this.store.committedSeq,
      ancestorCutoffs: new Map(),
      localOpSeq: 0,
      localCommitSeq: 0,
      hadDanglingOpsAtClose: false,
      inFlightOps: new Set(),
      readSet: new Set(),
      writeSet: new Set(),
      predicateScans: [],
      committedLog: new Map(),
      delta: new Map(),
    };
    this.store.registerActiveRoot(frame);
    this.hooks.onFrameCreated?.(frame);
    return frame;
  }

  protected detectConflicts(frame: TransactionFrame): void {
    this.hooks.beforeDetectConflicts?.(frame);
    const touchedKeys = new Set<TableKey>([...frame.readSet, ...frame.writeSet]);

    for (const key of touchedKeys) {
      let ancestor: TransactionFrame | null = frame.parent;
      while (ancestor !== null) {
        const cutoff = frame.ancestorCutoffs.get(ancestor.frameId) ?? 0;
        if (latestCommittedSeqInFrame(ancestor, key) > cutoff) {
          throw new ConflictError(
            "Transaction conflict: ancestor or committed sibling modified key after snapshot.",
          );
        }
        ancestor = ancestor.parent;
      }

      if (this.store.latestCommitSeq(key) > frame.storeSnapshotSeq) {
        throw new ConflictError("Transaction conflict: backing store modified key after snapshot.");
      }
    }

    for (const watch of frame.predicateScans) {
      this.validatePredicateWatchAgainstAncestors(watch, frame.parent);
    }
  }

  private validatePredicateWatchAgainstAncestors(
    watch: PredicateWatch,
    parentFrame: TransactionFrame | null,
  ): void {
    let ancestor = parentFrame;
    while (ancestor !== null) {
      const cutoff = watch.baselineCutoffs.get(ancestor.frameId) ?? 0;
      for (const [tableKey, entries] of ancestor.committedLog.entries()) {
        const parsed = parseTableKey(tableKey);
        if (parsed.table !== watch.table || entries.length === 0) {
          continue;
        }
        const latest = entries[entries.length - 1]!;
        if (latest.seq <= cutoff) {
          continue;
        }
        const wasMatched = watch.matchedIds.has(parsed.id);
        const matchesNow = latest.value !== TOMBSTONE && watch.predicate(latest.value);
        if (wasMatched) {
          throw new ConflictError(
            "Transaction conflict: a matched record in a scanned query was modified or deleted by an ancestor/sibling.",
          );
        }
        if (matchesNow) {
          throw new ConflictError(
            "Transaction conflict: a phantom record matching a scanned query was committed by an ancestor/sibling.",
          );
        }
      }
      ancestor = ancestor.parent;
    }

    for (const id of this.store.getKnownIdsForTable(watch.table)) {
      const tableKey = makeTableKey(watch.table, id);
      const latestStore = this.store.latestStoreEntry(tableKey);
      if (latestStore === undefined || latestStore.commitSeq <= watch.baselineStoreSeq) {
        continue;
      }
      const wasMatched = watch.matchedIds.has(id);
      const matchesNow = latestStore.value !== TOMBSTONE && watch.predicate(latestStore.value);
      if (wasMatched) {
        throw new ConflictError(
          "Transaction conflict: a matched record in a scanned query was modified or deleted in backing store.",
        );
      }
      if (matchesNow) {
        throw new ConflictError(
          "Transaction conflict: a phantom record matching a scanned query was committed in backing store.",
        );
      }
    }
  }

  private async commitNested<T>(frame: TransactionFrame, work: () => Promise<T>): Promise<T> {
    const parent = frame.parent!;
    let result!: T;
    let workError: unknown;
    let hasWorkError = false;
    let committed = false;

    try {
      try {
        result = await this.store.txStorage.run(frame, work);
      } catch (err) {
        workError = err;
        hasWorkError = true;
      }

      frame.state = "CLOSING";

      if (hasWorkError) {
        throw workError;
      }

      await this.settleFrameInFlightOps(frame);

      if (frame.hadDanglingOpsAtClose || !areAncestorsActive(parent)) {
        throw new ConflictError(
          frame.hadDanglingOpsAtClose
            ? "Transaction aborted because in-flight operations remained unfinished when scope returned."
            : "Nested transaction aborted because an ancestor left ACTIVE state.",
        );
      }

      this.detectConflicts(frame);

      if (frame.delta.size > 0) {
        const parentCommitSeq = ++parent.localCommitSeq;
        for (const [key, entry] of frame.delta.entries()) {
          const cloned = entry.value === TOMBSTONE ? TOMBSTONE : structuredClone(entry.value);
          parent.delta.set(key, { opSeq: ++parent.localOpSeq, value: cloned });
          appendCommittedLog(parent.committedLog, key, {
            seq: parentCommitSeq,
            value: cloned === TOMBSTONE ? TOMBSTONE : structuredClone(cloned),
          });
        }
      }
      for (const k of frame.readSet) {
        parent.readSet.add(k);
      }
      for (const k of frame.writeSet) {
        parent.writeSet.add(k);
      }
      for (const watch of frame.predicateScans) {
        parent.predicateScans.push(reanchorWatchExcludingFrame(watch, parent));
      }

      this.clearFrameStateAndClose(frame);
      committed = true;
      return result;
    } finally {
      if (!committed) {
        await this.safeBestEffortAbortCleanup(frame);
      }
    }
  }

  private async commitRoot<T>(work: () => Promise<T>): Promise<T> {
    const releaseMutex = await this.store.txMutex.acquire();
    let frame: TransactionFrame | undefined;
    let result!: T;
    let workError: unknown;
    let hasWorkError = false;
    let committed = false;

    try {
      frame = this.beginTransaction(null);

      try {
        result = await this.store.txStorage.run(frame, work);
      } catch (err) {
        workError = err;
        hasWorkError = true;
      }

      frame.state = "CLOSING";
      frame.root.state = "CLOSING";

      if (hasWorkError) {
        throw workError;
      }

      await this.settleFrameInFlightOps(frame);

      if (frame.hadDanglingOpsAtClose) {
        throw new ConflictError(
          "Root transaction aborted because in-flight operations remained unfinished when scope returned.",
        );
      }

      this.detectConflicts(frame);

      if (frame.delta.size > 0) {
        const newStoreSeq = ++this.store.committedSeq;
        for (const [key, entry] of frame.delta.entries()) {
          this.store.applyCommittedWrite(key, entry.value, newStoreSeq);
        }
      }

      this.clearFrameStateAndClose(frame);
      committed = true;
      return result;
    } finally {
      try {
        if (frame !== undefined && !committed) {
          await this.safeBestEffortAbortCleanup(frame);
        }
        if (frame !== undefined) {
          this.store.unregisterActiveRoot(frame);
        }
        this.safeBestEffortPruneHistory();
      } finally {
        releaseMutex();
      }
    }
  }

  protected async settleFrameInFlightOps(frame: TransactionFrame): Promise<void> {
    const pending = [...frame.inFlightOps];
    if (pending.length > 0) {
      frame.hadDanglingOpsAtClose = true;
    }
    const settlementPromise = pending.length > 0 ? Promise.allSettled(pending) : null;
    if (this.hooks.beforeSettleInFlightOps !== undefined) {
      await this.hooks.beforeSettleInFlightOps(frame);
    }
    if (settlementPromise !== null) {
      await settlementPromise;
      frame.inFlightOps.clear();
    }
  }

  protected rollbackFrame(frame: TransactionFrame): void {
    this.hooks.beforeRollbackFrame?.(frame);
    this.clearFrameStateAndClose(frame);
  }

  private clearFrameStateAndClose(frame: TransactionFrame): void {
    frame.delta.clear();
    frame.committedLog.clear();
    frame.readSet.clear();
    frame.writeSet.clear();
    frame.predicateScans.length = 0;
    frame.inFlightOps.clear();
    frame.state = "CLOSED";
    if (frame.parent === null) {
      frame.root.state = "CLOSED";
    }
  }

  private forceFrameClosedEmergency(frame: TransactionFrame): void {
    try {
      frame.delta.clear();
    } catch {
      /* ignore */
    }
    try {
      frame.committedLog.clear();
    } catch {
      /* ignore */
    }
    try {
      frame.readSet.clear();
    } catch {
      /* ignore */
    }
    try {
      frame.writeSet.clear();
    } catch {
      /* ignore */
    }
    try {
      frame.predicateScans.length = 0;
    } catch {
      /* ignore */
    }
    try {
      frame.inFlightOps.clear();
    } catch {
      /* ignore */
    }
    frame.state = "CLOSED";
    if (frame.parent === null) {
      frame.root.state = "CLOSED";
    }
  }

  private async safeBestEffortAbortCleanup(frame: TransactionFrame): Promise<void> {
    try {
      await this.settleFrameInFlightOps(frame);
    } catch (err) {
      try {
        this.hooks.onCleanupWarning?.(err);
      } catch {
        /* ignore diagnostic sink fault */
      }
    }
    try {
      this.rollbackFrame(frame);
    } catch (err) {
      try {
        this.hooks.onCleanupWarning?.(err);
      } catch {
        /* ignore diagnostic sink fault */
      }
    } finally {
      this.forceFrameClosedEmergency(frame);
    }
  }

  private safeBestEffortPruneHistory(): void {
    try {
      this.store.pruneUnreferencedHistory();
    } catch (err) {
      try {
        this.hooks.onPruneWarning?.(err);
      } catch {
        /* ignore diagnostic sink fault */
      }
    }
  }
}
