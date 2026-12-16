import { describe, expect, it } from "vitest";
import { asOwnerId } from "@/domain/ids";
import { ConflictError } from "@/infrastructure/errors";
import { InMemoryConversationRepository } from "@/repositories/in-memory/in-memory-conversation-repository";
import {
  InMemoryStore,
  InMemoryUnitOfWork,
  type TransactionFrame,
  type UnitOfWorkHooks,
} from "@/repositories/in-memory/in-memory-store";
import { InMemoryTaskRepository } from "@/repositories/in-memory/in-memory-task-repository";

const OWNER_A = asOwnerId("owner-a");

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createHarness(hooks?: UnitOfWorkHooks) {
  const store = new InMemoryStore({
    now: () => "2026-12-16T10:00:00.000Z",
    hooks,
  });
  const uow = new InMemoryUnitOfWork(store, hooks);
  const taskRepo = new InMemoryTaskRepository(store);
  const convRepo = new InMemoryConversationRepository(store);
  return { store, uow, taskRepo, convRepo };
}

class TestableUnitOfWork extends InMemoryUnitOfWork {
  triggerRollback(frame: TransactionFrame): void {
    this.rollbackFrame(frame);
  }
}

describe("repositories/in-memory/InMemoryUnitOfWork (C-1 through C-18)", () => {
  describe("C-1 & C-6: Multi-repo rollback, concurrency serialization, and escaped async guards", () => {
    it("rolls back multi-repository mutations atomically on failure", async () => {
      const { uow, taskRepo, convRepo } = createHarness();
      const baseline = await taskRepo.create(OWNER_A, { title: "Baseline" });

      await expect(
        uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "Tx task" });
          await taskRepo.update(OWNER_A, baseline.id, { title: "Modified baseline" });
          await convRepo.createConversation(OWNER_A, { title: "Tx conv" });
          throw new Error("boom");
        }),
      ).rejects.toThrow("boom");

      expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toEqual(["Baseline"]);
      expect((await convRepo.listConversations(OWNER_A)).items).toEqual([]);
    });

    it("serializes top-level transactions and hides uncommitted writes from external callers", async () => {
      const { uow, taskRepo } = createHarness();
      const enteredTx1 = createDeferred();
      const releaseTx1 = createDeferred();

      const tx1 = uow.runInTransaction(async () => {
        await taskRepo.create(OWNER_A, { title: "Uncommitted Tx1" });
        enteredTx1.resolve();
        await releaseTx1.promise;
        return "tx1-done";
      });

      await enteredTx1.promise;
      // External non-tx read serializes on txMutex until tx1 commits, never seeing uncommitted intermediate state
      const externalReadPromise = taskRepo.list(OWNER_A);
      const tx2Promise = uow.runInTransaction(async () => {
        const current = await taskRepo.list(OWNER_A);
        await taskRepo.create(OWNER_A, { title: `Tx2 saw ${current.totalCount}` });
        return "tx2-done";
      });

      releaseTx1.resolve();
      const [res1, extPage, res2] = await Promise.all([tx1, externalReadPromise, tx2Promise]);
      expect(res1).toBe("tx1-done");
      expect(res2).toBe("tx2-done");
      expect(extPage.totalCount).toBe(1);
      expect((await taskRepo.list(OWNER_A)).totalCount).toBe(2);
    });

    it("C-6: rejects escaped detached async repository work after transaction closes", async () => {
      const { uow, taskRepo } = createHarness();
      let escapedOp!: Promise<unknown>;

      await uow.runInTransaction(async () => {
        await taskRepo.create(OWNER_A, { title: "Committed" });
        escapedOp = new Promise((resolve) => {
          setTimeout(() => {
            resolve(taskRepo.create(OWNER_A, { title: "Escaped write" }));
          }, 5);
        });
      });

      await expect(escapedOp).rejects.toBeInstanceOf(ConflictError);
      expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toEqual(["Committed"]);
    });
  });

  describe("C-9 & C-10: Unfinished in-flight ops, CLOSING state, and nested tracking", () => {
    it("aborts and settles dangling in-flight op when work() resolves cleanly (#1)", async () => {
      const { store, uow, taskRepo } = createHarness();
      let danglingPromise!: Promise<unknown>;

      await expect(
        uow.runInTransaction(async () => {
          danglingPromise = taskRepo.create(OWNER_A, { title: "Dangling" });
          // Return without awaiting danglingPromise
        }),
      ).rejects.toBeInstanceOf(ConflictError);

      await expect(danglingPromise).rejects.toBeInstanceOf(ConflictError);
      expect(store.txMutex.isLocked()).toBe(false);
      expect((await taskRepo.list(OWNER_A)).totalCount).toBe(0);
    });

    it("settles dangling in-flight ops before discarding delta when work() throws (#2)", async () => {
      const { store, uow, taskRepo } = createHarness();
      let danglingSettled = false;

      await expect(
        uow.runInTransaction(async () => {
          void taskRepo
            .create(OWNER_A, { title: "Dangling" })
            .catch(() => undefined)
            .finally(() => {
              danglingSettled = true;
            });
          throw new Error("Primary work error");
        }),
      ).rejects.toThrow("Primary work error");

      expect(danglingSettled).toBe(true);
      expect(store.txMutex.isLocked()).toBe(false);
      expect((await taskRepo.list(OWNER_A)).totalCount).toBe(0);
    });

    it("rejects operations spawned during CLOSING (#3)", async () => {
      const frames: TransactionFrame[] = [];
      const { store, uow, taskRepo } = createHarness({
        onFrameCreated: (f) => frames.push(f),
        beforeSettleInFlightOps: async (frame) => {
          await store.txStorage.run(frame, () =>
            taskRepo.create(OWNER_A, { title: "During closing" }),
          );
        },
      });

      await expect(
        uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "Before closing" });
        }),
      ).rejects.toBeInstanceOf(ConflictError);

      expect(frames[0]?.state).toBe("CLOSED");
      expect((await taskRepo.list(OWNER_A)).totalCount).toBe(0);
    });

    it("C-10: tracks unawaited nested runInTransaction in parent inFlightOps and aborts cleanly", async () => {
      const { store, uow, taskRepo } = createHarness();
      let unawaitedNested!: Promise<unknown>;

      await expect(
        uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "Outer write" });
          unawaitedNested = uow.runInTransaction(async () => {
            await taskRepo.create(OWNER_A, { title: "Nested unawaited" });
          });
        }),
      ).rejects.toBeInstanceOf(ConflictError);

      await expect(unawaitedNested).rejects.toBeInstanceOf(ConflictError);
      expect(store.txMutex.isLocked()).toBe(false);
      expect((await taskRepo.list(OWNER_A)).totalCount).toBe(0);
    });
  });

  describe("C-11: Nested savepoint isolation & concurrent parent/sibling overlays", () => {
    it("preserves concurrent parent op when failing child rolls back (#1)", async () => {
      const { uow, taskRepo } = createHarness();

      await uow.runInTransaction(async () => {
        const parentOp = taskRepo.create(OWNER_A, { title: "Task A" });

        await expect(
          uow.runInTransaction(async () => {
            await taskRepo.create(OWNER_A, { title: "Task B" });
            throw new Error("child failed");
          }),
        ).rejects.toThrow("child failed");

        await parentOp;
      });

      expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toEqual(["Task A"]);
    });

    it("preserves disjoint committing sibling when competing sibling rolls back (#2)", async () => {
      const { uow, taskRepo } = createHarness();

      await uow.runInTransaction(async () => {
        const t1 = uow
          .runInTransaction(async () => {
            await taskRepo.create(OWNER_A, { title: "Task B" });
            throw new Error("T1 failed");
          })
          .catch(() => "rolled-back");

        const t2 = uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "Task C" });
          return "committed";
        });

        expect(await Promise.all([t1, t2])).toEqual(["rolled-back", "committed"]);
      });

      expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toEqual(["Task C"]);
    });

    it("prevents dirty reads across concurrent siblings (#3) and detects same-key conflict (#4)", async () => {
      const { uow, taskRepo } = createHarness();
      const seed = await taskRepo.create(OWNER_A, { title: "Initial" });

      await uow.runInTransaction(async () => {
        const t1Wrote = createDeferred();
        const allowT1Continue = createDeferred();

        const t1 = uow.runInTransaction(async () => {
          const created = await taskRepo.create(OWNER_A, { title: "Uncommitted T1" });
          t1Wrote.resolve();
          await allowT1Continue.promise;
          return created;
        });

        await t1Wrote.promise;
        const t2 = uow.runInTransaction(async () => {
          const list = await taskRepo.list(OWNER_A);
          return list.items.map((t) => t.title);
        });

        const t2Seen = await t2;
        expect(t2Seen).toEqual(["Initial"]);
        allowT1Continue.resolve();
        await t1;
      });

      // Same-key conflict between concurrent siblings
      await uow.runInTransaction(async () => {
        const s1Read = createDeferred();
        const s2Committed = createDeferred();

        const s1 = uow.runInTransaction(async () => {
          await taskRepo.findById(OWNER_A, seed.id);
          s1Read.resolve();
          await s2Committed.promise;
          await taskRepo.update(OWNER_A, seed.id, { title: "S1 update" });
        });

        await s1Read.promise;
        await uow.runInTransaction(async () => {
          await taskRepo.update(OWNER_A, seed.id, { title: "S2 wins" });
        });
        s2Committed.resolve();

        await expect(s1).rejects.toBeInstanceOf(ConflictError);
      });

      expect((await taskRepo.findById(OWNER_A, seed.id))?.title).toBe("S2 wins");
    });
  });

  describe("C-12: Multi-level ancestor conflict propagation & stable MVCC reads (C12-T01..C12-T07)", () => {
    it("C12-T01: grandchild reads key, root modifies it, grandchild commit detects conflict", async () => {
      const { uow, taskRepo } = createHarness();
      const key = await taskRepo.create(OWNER_A, { title: "v0" });

      await uow.runInTransaction(async () => {
        const f2ReadDone = createDeferred();
        const f0Updated = createDeferred();

        const f1Promise = uow.runInTransaction(async () => {
          await expect(
            uow.runInTransaction(async () => {
              expect((await taskRepo.findById(OWNER_A, key.id))?.title).toBe("v0");
              f2ReadDone.resolve();
              await f0Updated.promise;
            }),
          ).rejects.toBeInstanceOf(ConflictError);
        });

        await f2ReadDone.promise;
        await taskRepo.update(OWNER_A, key.id, { title: "v1-by-F0" });
        f0Updated.resolve();
        await f1Promise;
      });

      expect((await taskRepo.findById(OWNER_A, key.id))?.title).toBe("v1-by-F0");
    });

    it("C12-T02: grandchild writes key, root modifies it, parent commit prevents lost updates", async () => {
      const { uow, taskRepo } = createHarness();
      const key = await taskRepo.create(OWNER_A, { title: "v0" });

      await uow.runInTransaction(async () => {
        const f1Ready = createDeferred();
        const f0Updated = createDeferred();

        const f1 = uow.runInTransaction(async () => {
          await uow.runInTransaction(async () => {
            await taskRepo.update(OWNER_A, key.id, { title: "v-F2" });
          });
          f1Ready.resolve();
          await f0Updated.promise;
        });

        await f1Ready.promise;
        await taskRepo.update(OWNER_A, key.id, { title: "v-F0" });
        f0Updated.resolve();

        await expect(f1).rejects.toBeInstanceOf(ConflictError);
      });

      expect((await taskRepo.findById(OWNER_A, key.id))?.title).toBe("v-F0");
    });

    it("C12-T03: child reads same key twice while parent modifies it; stable read + deterministic conflict", async () => {
      const { uow, taskRepo } = createHarness();
      const key = await taskRepo.create(OWNER_A, { title: "v1" });

      await uow.runInTransaction(async () => {
        const childRead1 = createDeferred();
        const parentWrote = createDeferred();

        const child = uow.runInTransaction(async () => {
          const first = await taskRepo.findById(OWNER_A, key.id);
          expect(first?.title).toBe("v1");
          childRead1.resolve();
          await parentWrote.promise;
          const second = await taskRepo.findById(OWNER_A, key.id);
          expect(second?.title).toBe("v1");
        });

        await childRead1.promise;
        await taskRepo.update(OWNER_A, key.id, { title: "v2" });
        parentWrote.resolve();

        await expect(child).rejects.toBeInstanceOf(ConflictError);
      });
    });

    it("C12-T04: read-only grandchild commits; subsequent ancestor modification detected at parent validation", async () => {
      const { uow, taskRepo } = createHarness();
      const key = await taskRepo.create(OWNER_A, { title: "v0" });

      await uow.runInTransaction(async () => {
        const f1MergedReadOnlyF2 = createDeferred();
        const f0Updated = createDeferred();

        const f1 = uow.runInTransaction(async () => {
          await uow.runInTransaction(async () => {
            await taskRepo.findById(OWNER_A, key.id);
          });
          f1MergedReadOnlyF2.resolve();
          await f0Updated.promise;
        });

        await f1MergedReadOnlyF2.promise;
        await taskRepo.update(OWNER_A, key.id, { title: "v-F0" });
        f0Updated.resolve();

        await expect(f1).rejects.toBeInstanceOf(ConflictError);
      });
    });

    it("C12-T05 & C12-T06 & C12-T07: three-level disjoint commits, atomic no-partial-merge, and zero post-conflict deadlock", async () => {
      const { store, uow, taskRepo } = createHarness();

      // C12-T05: Disjoint writes across 3 levels
      await uow.runInTransaction(async () => {
        await taskRepo.create(OWNER_A, { title: "Task A" });
        await uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "Task B" });
          await uow.runInTransaction(async () => {
            await taskRepo.create(OWNER_A, { title: "Task C" });
          });
        });
      });
      expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title).sort()).toEqual([
        "Task A",
        "Task B",
        "Task C",
      ]);

      // C12-T06: Partial merge prevention when F2 writes disjoint Task X + conflicting Task Y
      const conflictKey = await taskRepo.create(OWNER_A, { title: "Task Y v0" });
      await uow.runInTransaction(async () => {
        const f2TouchedY = createDeferred();
        const f0ModifiedY = createDeferred();

        const f1 = uow.runInTransaction(async () => {
          await expect(
            uow.runInTransaction(async () => {
              await taskRepo.create(OWNER_A, { title: "Task X" });
              await taskRepo.findById(OWNER_A, conflictKey.id);
              await taskRepo.update(OWNER_A, conflictKey.id, { title: "Task Y by F2" });
              f2TouchedY.resolve();
              await f0ModifiedY.promise;
            }),
          ).rejects.toBeInstanceOf(ConflictError);
        });

        await f2TouchedY.promise;
        await taskRepo.update(OWNER_A, conflictKey.id, { title: "Task Y by F0" });
        f0ModifiedY.resolve();
        await f1;
      });

      const titlesAfter = (await taskRepo.list(OWNER_A)).items.map((t) => t.title);
      expect(titlesAfter).not.toContain("Task X");
      expect(titlesAfter).toContain("Task Y by F0");

      // C12-T07: Subsequent transaction executes cleanly with no stale context or deadlock
      expect(store.txStorage.getStore()).toBeUndefined();
      expect(store.txMutex.isLocked()).toBe(false);
      await uow.runInTransaction(async () => {
        await taskRepo.create(OWNER_A, { title: "Post-C12 Healthy" });
      });
      expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toContain(
        "Post-C12 Healthy",
      );
    });
  });

  describe("C-13: Write allocation vs. commit visibility (C13-T01..C13-T05)", () => {
    it("C13-T01 & C13-T02 & C13-T03 & C13-T04: delayed sibling commit invisibility, repeatable read, conflict, and disjoint pass", async () => {
      const { uow, taskRepo } = createHarness();
      const k = await taskRepo.create(OWNER_A, { title: "v0" });
      const k2 = await taskRepo.create(OWNER_A, { title: "k2-v0" });

      // C13-T01 + C13-T02 + C13-T03: F1 allocates write, F2 starts before F1 commits, F1 commits, F2 still sees v0 twice, and F2 write conflicts
      await uow.runInTransaction(async () => {
        const f1Wrote = createDeferred();
        const f2Started = createDeferred();
        const f1Committed = createDeferred();

        const f1 = uow.runInTransaction(async () => {
          await taskRepo.update(OWNER_A, k.id, { title: "v1-late" });
          f1Wrote.resolve();
          await f2Started.promise;
        });

        await f1Wrote.promise;

        const f2 = uow.runInTransaction(async () => {
          f2Started.resolve();
          expect((await taskRepo.findById(OWNER_A, k.id))?.title).toBe("v0");
          await f1Committed.promise;
          expect((await taskRepo.findById(OWNER_A, k.id))?.title).toBe("v0");
          await taskRepo.create(OWNER_A, { title: "Dependent on stale v0" });
        });

        await f1;
        f1Committed.resolve();
        await expect(f2).rejects.toBeInstanceOf(ConflictError);
      });

      expect((await taskRepo.findById(OWNER_A, k.id))?.title).toBe("v1-late");

      // C13-T04: Disjoint sibling write commits cleanly without false conflict
      await uow.runInTransaction(async () => {
        const f2ReadK = createDeferred();
        const f1Done = createDeferred();

        const f2 = uow.runInTransaction(async () => {
          await taskRepo.findById(OWNER_A, k.id);
          f2ReadK.resolve();
          await f1Done.promise;
          await taskRepo.update(OWNER_A, k.id, { title: "v2-clean" });
        });

        await f2ReadK.promise;
        await uow.runInTransaction(async () => {
          await taskRepo.update(OWNER_A, k2.id, { title: "k2-v1" });
        });
        f1Done.resolve();
        await f2;
      });

      expect((await taskRepo.findById(OWNER_A, k.id))?.title).toBe("v2-clean");
      expect((await taskRepo.findById(OWNER_A, k2.id))?.title).toBe("k2-v1");
    });

    it("C13-T05: three-level nested delayed sibling commits and failed rollback leak check", async () => {
      const { uow, taskRepo } = createHarness();
      const target = await taskRepo.create(OWNER_A, { title: "base" });

      await uow.runInTransaction(async () => {
        await uow.runInTransaction(async () => {
          const sFailDone = createDeferred();
          const sGoodRead = createDeferred();

          const sFail = uow
            .runInTransaction(async () => {
              await taskRepo.update(OWNER_A, target.id, { title: "aborted-sibling" });
              throw new Error("rollback-sibling");
            })
            .catch(() => {
              sFailDone.resolve();
            });

          const sGood = uow.runInTransaction(async () => {
            await sFailDone.promise;
            const seen = await taskRepo.findById(OWNER_A, target.id);
            expect(seen?.title).toBe("base");
            sGoodRead.resolve();
            await taskRepo.update(OWNER_A, target.id, { title: "good-level-3" });
          });

          await Promise.all([sFail, sGood]);
          await sGoodRead.promise;
        });
      });

      expect((await taskRepo.findById(OWNER_A, target.id))?.title).toBe("good-level-3");
    });
  });

  describe("C-14: Phantom reads during collection scans & PredicateWatch (C14-T01..C14-T05)", () => {
    it("C14-T01: detects matching phantom insertion while keeping scan snapshot stable", async () => {
      const { uow, taskRepo } = createHarness();
      await taskRepo.create(OWNER_A, { title: "Todo 1", status: "TODO" });

      await uow.runInTransaction(async () => {
        const f1Scanned = createDeferred();
        const f2Committed = createDeferred();

        const f1 = uow.runInTransaction(async () => {
          const scan1 = await taskRepo.list(OWNER_A, { status: "TODO" });
          expect(scan1.totalCount).toBe(1);
          f1Scanned.resolve();
          await f2Committed.promise;
          const scan2 = await taskRepo.list(OWNER_A, { status: "TODO" });
          expect(scan2.totalCount).toBe(1);
          await taskRepo.create(OWNER_A, { title: "Dependent", status: "TODO" });
        });

        await f1Scanned.promise;
        await uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "Phantom Todo 2", status: "TODO" });
        });
        f2Committed.resolve();

        await expect(f1).rejects.toBeInstanceOf(ConflictError);
      });
    });

    it("C14-T02 (strengthened): snapshot stability + commit-time conflict & clean rollback after matching deletion", async () => {
      const frames: TransactionFrame[] = [];
      const { uow, taskRepo } = createHarness({ onFrameCreated: (f) => frames.push(f) });
      const matchingTask = await taskRepo.create(OWNER_A, { title: "Match T", status: "TODO" });

      await uow.runInTransaction(async () => {
        const f1Scanned = createDeferred();
        const f2Deleted = createDeferred();

        const f1 = uow.runInTransaction(async () => {
          const s1 = await taskRepo.list(OWNER_A, { status: "TODO" });
          expect(s1.items.map((t) => t.id)).toEqual([matchingTask.id]);
          f1Scanned.resolve();
          await f2Deleted.promise;

          // Snapshot stability: F1 still observes matchingTask before committing
          const s2 = await taskRepo.list(OWNER_A, { status: "TODO" });
          expect(s2.items.map((t) => t.id)).toEqual([matchingTask.id]);

          // F1 writes another task and tries to commit -> must fail with ConflictError and roll back cleanly
          await taskRepo.create(OWNER_A, { title: "T_other", status: "BLOCKED" });
        });

        await f1Scanned.promise;
        await uow.runInTransaction(async () => {
          await taskRepo.softDelete(OWNER_A, matchingTask.id, "2026-12-16T10:05:00.000Z");
        });
        f2Deleted.resolve();

        await expect(f1).rejects.toBeInstanceOf(ConflictError);
      });

      const f1Frame = frames[1]!;
      expect(f1Frame.state).toBe("CLOSED");
      expect(f1Frame.delta.size).toBe(0);
      expect(f1Frame.predicateScans.length).toBe(0);
      expect(await taskRepo.findById(OWNER_A, matchingTask.id)).toBeNull();
      expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).not.toContain("T_other");
    });

    it("C14-T03: non-matching insertion causes zero false conflict", async () => {
      const { uow, taskRepo } = createHarness();
      await taskRepo.create(OWNER_A, { title: "Todo 1", status: "TODO" });

      await uow.runInTransaction(async () => {
        const f1Scanned = createDeferred();
        const f2Committed = createDeferred();

        const f1 = uow.runInTransaction(async () => {
          const scan = await taskRepo.list(OWNER_A, { status: "TODO" });
          expect(scan.totalCount).toBe(1);
          f1Scanned.resolve();
          await f2Committed.promise;
          await taskRepo.create(OWNER_A, { title: "Todo 2", status: "TODO" });
        });

        await f1Scanned.promise;
        await uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "Completed unrelated", status: "COMPLETED" });
        });
        f2Committed.resolve();

        await expect(f1).resolves.toBeUndefined();
      });

      expect((await taskRepo.list(OWNER_A, { status: "TODO" })).totalCount).toBe(2);
    });

    it("C14-T04: filter membership transition (update entering/leaving filter) triggers conflict on commit", async () => {
      const { uow, taskRepo } = createHarness();
      const task = await taskRepo.create(OWNER_A, {
        title: "Initially completed",
        status: "COMPLETED",
      });

      await uow.runInTransaction(async () => {
        const f1Scanned = createDeferred();
        const f2Updated = createDeferred();

        const f1 = uow.runInTransaction(async () => {
          expect((await taskRepo.list(OWNER_A, { status: "TODO" })).totalCount).toBe(0);
          f1Scanned.resolve();
          await f2Updated.promise;
          expect((await taskRepo.list(OWNER_A, { status: "TODO" })).totalCount).toBe(0);
          await taskRepo.create(OWNER_A, { title: "Commit fails", status: "TODO" });
        });

        await f1Scanned.promise;
        await uow.runInTransaction(async () => {
          await taskRepo.update(OWNER_A, task.id, { status: "TODO" });
        });
        f2Updated.resolve();

        await expect(f1).rejects.toBeInstanceOf(ConflictError);
      });
    });

    it("C14-T05: pagination consistency across concurrent matching inserts/deletes", async () => {
      const { uow, taskRepo } = createHarness();
      for (let i = 1; i <= 4; i++) {
        await taskRepo.create(OWNER_A, {
          title: `Task ${i}`,
          status: "TODO",
          nowIso: `2026-12-16T10:0${i}:00.000Z`,
        });
      }

      await uow.runInTransaction(async () => {
        const f1Page1 = createDeferred();
        const f2Mutated = createDeferred();

        const f1 = uow.runInTransaction(async () => {
          const p1 = await taskRepo.list(OWNER_A, {
            status: "TODO",
            sortBy: "createdAt",
            sortOrder: "asc",
            limit: 2,
          });
          expect(p1.totalCount).toBe(4);
          expect(p1.items.map((t) => t.title)).toEqual(["Task 1", "Task 2"]);
          f1Page1.resolve();
          await f2Mutated.promise;

          const p2 = await taskRepo.list(OWNER_A, {
            status: "TODO",
            sortBy: "createdAt",
            sortOrder: "asc",
            limit: 2,
            cursor: p1.nextCursor!,
          });
          expect(p2.totalCount).toBe(4);
          expect(p2.items.map((t) => t.title)).toEqual(["Task 3", "Task 4"]);
        });

        await f1Page1.promise;
        await uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, {
            title: "Task 5",
            status: "TODO",
            nowIso: "2026-12-16T10:05:00.000Z",
          });
        });
        f2Mutated.resolve();

        await expect(f1).rejects.toBeInstanceOf(ConflictError);
      });
    });
  });

  describe("C-15: Commit-validation exception rollback, closure & mutex release (C15-T01..C15-T06)", () => {
    it("C15-T01: nested commit conflict rolls back child delta and closes child frame", async () => {
      const frames: TransactionFrame[] = [];
      const { uow, taskRepo } = createHarness({ onFrameCreated: (f) => frames.push(f) });
      const key = await taskRepo.create(OWNER_A, { title: "v0" });

      await uow.runInTransaction(async () => {
        const f1Read = createDeferred();
        const f0Wrote = createDeferred();

        const f1 = uow.runInTransaction(async () => {
          await taskRepo.findById(OWNER_A, key.id);
          await taskRepo.create(OWNER_A, { title: "C1" });
          f1Read.resolve();
          await f0Wrote.promise;
        });

        await f1Read.promise;
        await taskRepo.update(OWNER_A, key.id, { title: "v1" });
        f0Wrote.resolve();

        await expect(f1).rejects.toBeInstanceOf(ConflictError);
      });

      const childFrame = frames[1]!;
      expect(childFrame.state).toBe("CLOSED");
      expect(childFrame.delta.size).toBe(0);
      expect(childFrame.committedLog.size).toBe(0);
      expect(childFrame.readSet.size).toBe(0);
      expect(childFrame.writeSet.size).toBe(0);
      expect(childFrame.predicateScans.length).toBe(0);
      expect(childFrame.inFlightOps.size).toBe(0);
      expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toEqual(["v1"]);
    });

    it("C15-T02: root commit conflict rolls back root delta, closes root frame, and blocks escaped context", async () => {
      const frames: TransactionFrame[] = [];
      const { store, uow, taskRepo } = createHarness({
        onFrameCreated: (f) => frames.push(f),
        beforeDetectConflicts: () => {
          throw new ConflictError("Simulated root detectConflicts failure");
        },
      });
      const k = await taskRepo.create(OWNER_A, { title: "v0" });

      let capturedStorageOp: (() => Promise<unknown>) | undefined;
      await expect(
        uow.runInTransaction(async () => {
          await taskRepo.findById(OWNER_A, k.id);
          await taskRepo.create(OWNER_A, { title: "R1" });
          const capturedFrame = store.txStorage.getStore()!;
          capturedStorageOp = () =>
            store.txStorage.run(capturedFrame, () => taskRepo.create(OWNER_A, { title: "Late" }));
        }),
      ).rejects.toBeInstanceOf(ConflictError);

      const rootFrame = frames[0]!;
      expect(rootFrame.state).toBe("CLOSED");
      expect(rootFrame.root.state).toBe("CLOSED");
      expect(rootFrame.delta.size).toBe(0);
      expect(store.txMutex.isLocked()).toBe(false);
      expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toEqual(["v0"]);
      await expect(capturedStorageOp!()).rejects.toBeInstanceOf(ConflictError);
    });

    it("C15-T03: parent remains usable after caught child commit conflict", async () => {
      const frames: TransactionFrame[] = [];
      const { uow, taskRepo } = createHarness({ onFrameCreated: (f) => frames.push(f) });
      const k = await taskRepo.create(OWNER_A, { title: "v0" });
      const p0 = await taskRepo.create(OWNER_A, { title: "P0" });

      await uow.runInTransaction(async () => {
        await taskRepo.create(OWNER_A, { title: "P1" });
        await taskRepo.update(OWNER_A, k.id, { title: "v1" });

        try {
          await uow.runInTransaction(async () => {
            await taskRepo.create(OWNER_A, { title: "C_bad" });
            throw new ConflictError("Nested validation conflict");
          });
        } catch (err) {
          expect(err).toBeInstanceOf(ConflictError);
          expect(frames[0]?.state).toBe("ACTIVE");
        }

        await taskRepo.create(OWNER_A, { title: "P2" });
        await taskRepo.update(OWNER_A, p0.id, { title: "P0-updated" });
      });

      expect(frames[0]?.state).toBe("CLOSED");
      expect(frames[1]?.state).toBe("CLOSED");
      const titles = (await taskRepo.list(OWNER_A)).items.map((t) => t.title);
      expect(titles).toContain("P1");
      expect(titles).toContain("P2");
      expect(titles).toContain("v1");
      expect(titles).toContain("P0-updated");
      expect(titles).not.toContain("C_bad");
    });

    it("C15-T04: new top-level transaction succeeds promptly after root commit conflict", async () => {
      let failFirst = true;
      const { store, uow, taskRepo } = createHarness({
        beforeDetectConflicts: () => {
          if (failFirst) {
            failFirst = false;
            throw new ConflictError("Root conflict");
          }
        },
      });
      await taskRepo.create(OWNER_A, { title: "v0" });

      await expect(
        uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "X1" });
        }),
      ).rejects.toBeInstanceOf(ConflictError);

      expect(store.txMutex.isLocked()).toBe(false);
      const t0 = Date.now();
      await uow.runInTransaction(async () => {
        await taskRepo.create(OWNER_A, { title: "X2" });
      });
      expect(Date.now() - t0).toBeLessThan(50);

      const titles = (await taskRepo.list(OWNER_A)).items.map((t) => t.title);
      expect(titles).not.toContain("X1");
      expect(titles).toContain("X2");
    });

    it("C15-T05: no partial parent merge occurs when nested validation fails", async () => {
      const frames: TransactionFrame[] = [];
      const { uow, taskRepo } = createHarness({ onFrameCreated: (f) => frames.push(f) });
      const k1 = await taskRepo.create(OWNER_A, { title: "K1-v0" });
      const k2 = await taskRepo.create(OWNER_A, { title: "K2-v0" });

      await uow.runInTransaction(async () => {
        const f0 = frames[0]!;
        const f1Touched = createDeferred();
        const f0ModifiedK2 = createDeferred();

        const f1 = uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "New1" });
          await taskRepo.create(OWNER_A, { title: "New2" });
          await taskRepo.update(OWNER_A, k1.id, { title: "K1-by-F1" });
          await taskRepo.update(OWNER_A, k2.id, { title: "K2-by-F1" });
          f1Touched.resolve();
          await f0ModifiedK2.promise;
        });

        await f1Touched.promise;
        const seqBefore = f0.localCommitSeq;
        await taskRepo.update(OWNER_A, k2.id, { title: "K2-by-F0" });
        const seqAfterF0Write = f0.localCommitSeq;
        f0ModifiedK2.resolve();

        await expect(f1).rejects.toBeInstanceOf(ConflictError);
        expect(seqAfterF0Write).toBe(seqBefore + 1);
        expect(f0.localCommitSeq).toBe(seqAfterF0Write);
        expect(frames[1]?.state).toBe("CLOSED");
      });

      const titles = (await taskRepo.list(OWNER_A)).items.map((t) => t.title);
      expect(titles).toContain("K1-v0");
      expect(titles).toContain("K2-by-F0");
      expect(titles).not.toContain("New1");
      expect(titles).not.toContain("New2");
      expect(titles).not.toContain("K1-by-F1");
    });

    it("C15-T06: original ConflictError reference preserved, settlement precedes rollback, mutex released, and rollbackFrame idempotent", async () => {
      const originalError = new ConflictError("Exact original conflict", { key: "K" });
      const events: string[] = [];
      const frames: TransactionFrame[] = [];
      const store = new InMemoryStore({
        hooks: {
          onFrameCreated: (f) => frames.push(f),
          beforeSettleInFlightOps: () => {
            events.push("settle");
          },
          beforeDetectConflicts: () => {
            throw originalError;
          },
          beforeRollbackFrame: () => {
            events.push("rollback");
          },
        },
      });
      const uow = new TestableUnitOfWork(store);

      let caught: unknown;
      try {
        await uow.runInTransaction(async () => {
          // triggers detectConflicts
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBe(originalError);
      expect(store.txMutex.isLocked()).toBe(false);
      expect(events).toEqual(["settle", "settle", "rollback"]);
      expect(() => uow.triggerRollback(frames[0]!)).not.toThrow();
      expect(frames[0]?.state).toBe("CLOSED");
    });
  });

  describe("C-16, C-17 & C-18: Init mutex, non-masking pruning, nested mutex lifecycle & outcome separation", () => {
    it("C16-T01: root frame initialization failure releases txMutex without running work", async () => {
      class InitError extends Error {}
      const initErr = new InitError("beginTransaction failed");
      let workCalled = false;

      const { store, uow } = createHarness({
        beforeBeginRoot: () => {
          throw initErr;
        },
      });

      let caught: unknown;
      try {
        await uow.runInTransaction(async () => {
          workCalled = true;
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBe(initErr);
      expect(workCalled).toBe(false);
      expect(store.txMutex.isLocked()).toBe(false);
      expect(store.committedSeq).toBe(0);
    });

    it("C16-T02: history-pruning failure does not replace original ConflictError", async () => {
      class PruneError extends Error {}
      const originalConflict = new ConflictError("Original validation conflict");
      const pruneWarnings: unknown[] = [];

      const { store, uow, taskRepo } = createHarness({
        beforeDetectConflicts: () => {
          throw originalConflict;
        },
        beforePruneHistory: () => {
          throw new PruneError("prune failed");
        },
        onPruneWarning: (err) => pruneWarnings.push(err),
      });

      let caught: unknown;
      try {
        await uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "X1" });
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBe(originalConflict);
      expect(pruneWarnings.length).toBe(1);
      expect(pruneWarnings[0]).toBeInstanceOf(PruneError);
      expect(store.txMutex.isLocked()).toBe(false);
      expect((await taskRepo.list(OWNER_A)).totalCount).toBe(0);
    });

    it("C16-T03 (C-17 & C-18): verifies Case A suppression, Case B pre-commit settlement error, and Case C nested mutex retention until root exits", async () => {
      class CleanupError extends Error {}
      const primaryErr = new Error("Primary work error");
      const cleanupErr = new CleanupError("Cleanup fault");

      let mode: "none" | "rollback-fault" | "settle-fault" = "none";
      const warnings: unknown[] = [];
      const frames: TransactionFrame[] = [];

      const { store, uow, taskRepo } = createHarness({
        onFrameCreated: (f) => frames.push(f),
        onCleanupWarning: (err) => warnings.push(err),
        beforeRollbackFrame: () => {
          if (mode === "rollback-fault") {
            throw cleanupErr;
          }
        },
        beforeSettleInFlightOps: () => {
          if (mode === "settle-fault") {
            throw cleanupErr;
          }
        },
      });

      // Case A: Top-level suppressed post-error abort cleanup
      mode = "rollback-fault";
      await expect(
        uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "X1" });
          throw primaryErr;
        }),
      ).rejects.toBe(primaryErr);
      expect(warnings).toEqual([cleanupErr]);
      expect(frames[0]?.state).toBe("CLOSED");
      expect(frames[0]?.root.state).toBe("CLOSED");
      expect(store.txMutex.isLocked()).toBe(false);
      expect((await taskRepo.list(OWNER_A)).totalCount).toBe(0);

      // Case B: Top-level propagated pre-commit settlement failure
      warnings.length = 0;
      frames.length = 0;
      mode = "settle-fault";
      await expect(
        uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "X2" });
        }),
      ).rejects.toBe(cleanupErr);
      expect(frames[0]?.state).toBe("CLOSED");
      expect(frames[0]?.root.state).toBe("CLOSED");
      expect(store.txMutex.isLocked()).toBe(false);
      expect((await taskRepo.list(OWNER_A)).totalCount).toBe(0);

      // Case C: Nested child cleanup failure isolation & nested mutex lifecycle (C-18)
      for (const nestedSubcase of ["nested-case-a", "nested-case-b"] as const) {
        warnings.length = 0;
        frames.length = 0;
        mode = "none";

        await uow.runInTransaction(async () => {
          const rootFrame = frames[0]!;
          await taskRepo.create(OWNER_A, { title: `P0-${nestedSubcase}` });

          try {
            await uow.runInTransaction(async () => {
              await taskRepo.create(OWNER_A, { title: "Child-dirty" });
              if (nestedSubcase === "nested-case-a") {
                mode = "rollback-fault";
                throw primaryErr;
              }
              mode = "settle-fault";
            });
            expect.unreachable("Nested child should have thrown");
          } catch (err) {
            mode = "none"; // disarm before parent F0 exits
            const childFrame = frames[1]!;
            if (nestedSubcase === "nested-case-a") {
              expect(err).toBe(primaryErr);
              expect(warnings).toEqual([cleanupErr]);
            } else {
              expect(err).toBe(cleanupErr);
            }

            // CRITICAL C-18 ASSERTIONS: while parent F0 is active inside catch, txMutex MUST still be locked & root ACTIVE!
            expect(childFrame.state).toBe("CLOSED");
            expect(childFrame.delta.size).toBe(0);
            expect(rootFrame.state).toBe("ACTIVE");
            expect(rootFrame.root.state).toBe("ACTIVE");
            expect(store.txMutex.isLocked()).toBe(true);
          }

          await taskRepo.create(OWNER_A, { title: `P1-${nestedSubcase}` });
        });

        // Only after F0 exits commitRoot do F0, root, and txMutex transition to CLOSED / unlocked
        expect(frames[0]?.state).toBe("CLOSED");
        expect(frames[0]?.root.state).toBe("CLOSED");
        expect(store.txMutex.isLocked()).toBe(false);
      }

      // Immediate follow-up transaction R_next succeeds cleanly
      await uow.runInTransaction(async () => {
        await taskRepo.create(OWNER_A, { title: "R_next" });
      });
      const titles = (await taskRepo.list(OWNER_A)).items.map((t) => t.title).sort();
      expect(titles).toEqual([
        "P0-nested-case-a",
        "P0-nested-case-b",
        "P1-nested-case-a",
        "P1-nested-case-b",
        "R_next",
      ]);
    });

    it("C16-T04 (C-18): distinguishes init, pre-commit settlement, rollback cleanup, post-commit pruning, and unwinding pruning before subsequent R2", async () => {
      class InitError extends Error {}
      class CleanupError extends Error {}
      class PruneError extends Error {}
      const workErr = new Error("Primary work error");

      // Case 1: Initialization failure
      {
        let armed = true;
        const { store, uow, taskRepo } = createHarness({
          beforeBeginRoot: () => {
            if (armed) {
              armed = false;
              throw new InitError("init fail");
            }
          },
        });
        await expect(
          uow.runInTransaction(async () => {
            await taskRepo.create(OWNER_A, { title: "X1" });
          }),
        ).rejects.toBeInstanceOf(InitError);
        expect(store.txMutex.isLocked()).toBe(false);
        await uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "T_healthy" });
        });
        expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toEqual(["T_healthy"]);
      }

      // Case 2: Pre-commit settlement failure
      {
        let armed = true;
        const frames: TransactionFrame[] = [];
        const { store, uow, taskRepo } = createHarness({
          onFrameCreated: (f) => frames.push(f),
          beforeSettleInFlightOps: () => {
            if (armed) {
              armed = false;
              throw new CleanupError("settle fail");
            }
          },
        });
        await expect(
          uow.runInTransaction(async () => {
            await taskRepo.create(OWNER_A, { title: "X1" });
          }),
        ).rejects.toBeInstanceOf(CleanupError);
        expect(frames[0]?.state).toBe("CLOSED");
        expect(frames[0]?.root.state).toBe("CLOSED");
        expect(store.txMutex.isLocked()).toBe(false);
        await uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "T_healthy" });
        });
        expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toEqual(["T_healthy"]);
      }

      // Case 3: Rollback cleanup failure while unwinding primary error
      {
        let armed = true;
        const cleanupWarnings: unknown[] = [];
        const frames: TransactionFrame[] = [];
        const { store, uow, taskRepo } = createHarness({
          onFrameCreated: (f) => frames.push(f),
          onCleanupWarning: (err) => cleanupWarnings.push(err),
          beforeRollbackFrame: () => {
            if (armed) {
              armed = false;
              throw new CleanupError("rollback fail");
            }
          },
        });
        await expect(
          uow.runInTransaction(async () => {
            await taskRepo.create(OWNER_A, { title: "X1" });
            throw workErr;
          }),
        ).rejects.toBe(workErr);
        expect(cleanupWarnings.length).toBe(1);
        expect(cleanupWarnings[0]).toBeInstanceOf(CleanupError);
        expect(frames[0]?.state).toBe("CLOSED");
        expect(store.txMutex.isLocked()).toBe(false);
        await uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "T_healthy" });
        });
        expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toEqual(["T_healthy"]);
      }

      // Case 4: History-pruning failure AFTER successful commit -> R1 RESOLVES cleanly and X1 persists!
      {
        let armed = true;
        const pruneWarnings: unknown[] = [];
        const frames: TransactionFrame[] = [];
        const { store, uow, taskRepo } = createHarness({
          onFrameCreated: (f) => frames.push(f),
          onPruneWarning: (err) => pruneWarnings.push(err),
          beforePruneHistory: () => {
            if (armed) {
              armed = false;
              throw new PruneError("post-commit prune fail");
            }
          },
        });

        const x1 = await uow.runInTransaction(async () => {
          return taskRepo.create(OWNER_A, { title: "X1" });
        });
        expect(x1.title).toBe("X1");
        expect(pruneWarnings.length).toBe(1);
        expect(pruneWarnings[0]).toBeInstanceOf(PruneError);
        expect(frames[0]?.state).toBe("CLOSED");
        expect(frames[0]?.root.state).toBe("CLOSED");
        expect(store.txMutex.isLocked()).toBe(false);

        const tHealthy = await uow.runInTransaction(async () => {
          const persistedX1 = await taskRepo.findById(OWNER_A, x1.id);
          expect(persistedX1?.title).toBe("X1");
          return taskRepo.create(OWNER_A, { title: "T_healthy" });
        });
        expect(tHealthy.title).toBe("T_healthy");
      }

      // Case 5: History-pruning failure WHILE unwinding another error -> R1 rejects with original error
      {
        let armed = true;
        const pruneWarnings: unknown[] = [];
        const frames: TransactionFrame[] = [];
        const { store, uow, taskRepo } = createHarness({
          onFrameCreated: (f) => frames.push(f),
          onPruneWarning: (err) => pruneWarnings.push(err),
          beforePruneHistory: () => {
            if (armed) {
              armed = false;
              throw new PruneError("unwinding prune fail");
            }
          },
        });

        await expect(
          uow.runInTransaction(async () => {
            await taskRepo.create(OWNER_A, { title: "X1" });
            throw workErr;
          }),
        ).rejects.toBe(workErr);
        expect(pruneWarnings.length).toBe(1);
        expect(pruneWarnings[0]).toBeInstanceOf(PruneError);
        expect(frames[0]?.state).toBe("CLOSED");
        expect(store.txMutex.isLocked()).toBe(false);

        await uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "T_healthy" });
        });
        expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toEqual(["T_healthy"]);
      }
    });

    it("C16-T05 (C-17): separates Scenario A (frame === undefined on init failure) from Scenario B (post-init CLOSED & empty collections)", async () => {
      class InitError extends Error {}

      // Scenario A: Failure during root frame construction
      {
        let capturedFrame: TransactionFrame | undefined;
        let armed = true;
        const { store, uow, taskRepo } = createHarness({
          onFrameCreated: (f) => {
            capturedFrame = f;
          },
          beforeBeginRoot: () => {
            if (armed) {
              armed = false;
              throw new InitError("init fault");
            }
          },
        });
        const b0 = await taskRepo.create(OWNER_A, { title: "B0-v0" });
        const seqBefore = store.committedSeq;

        await expect(uow.runInTransaction(async () => undefined)).rejects.toBeInstanceOf(InitError);
        expect(capturedFrame).toBeUndefined();
        expect(store.txMutex.isLocked()).toBe(false);
        expect(store.getActiveDepth()).toBe(0);
        expect(store.txStorage.getStore()).toBeUndefined();
        expect(store.committedSeq).toBe(seqBefore);
        expect((await taskRepo.findById(OWNER_A, b0.id))?.title).toBe("B0-v0");

        await uow.runInTransaction(async () => {
          await taskRepo.create(OWNER_A, { title: "R_afterA" });
        });
        expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toContain("R_afterA");
      }

      // Scenario B: Failure after successful frame construction
      {
        let capturedFrame: TransactionFrame | undefined;
        let armedRollbackFault = true;
        const { store, uow, taskRepo } = createHarness({
          onFrameCreated: (f) => {
            capturedFrame = f;
          },
          beforeRollbackFrame: () => {
            if (armedRollbackFault) {
              armedRollbackFault = false;
              throw new Error("cleanup fault");
            }
          },
        });
        const b0 = await taskRepo.create(OWNER_A, { title: "B0-v0" });
        const seqBefore = store.committedSeq;

        await expect(
          uow.runInTransaction(async () => {
            await taskRepo.findById(OWNER_A, b0.id);
            await taskRepo.list(OWNER_A, { status: "TODO" });
            await taskRepo.create(OWNER_A, { title: "Dirty1" });
            await taskRepo.create(OWNER_A, { title: "Dirty2" });
            throw new Error("workError after dirty writes");
          }),
        ).rejects.toThrow("workError after dirty writes");

        expect(capturedFrame).toBeDefined();
        expect(capturedFrame!.state).toBe("CLOSED");
        expect(capturedFrame!.root.state).toBe("CLOSED");
        expect(capturedFrame!.delta.size).toBe(0);
        expect(capturedFrame!.committedLog.size).toBe(0);
        expect(capturedFrame!.readSet.size).toBe(0);
        expect(capturedFrame!.writeSet.size).toBe(0);
        expect(capturedFrame!.predicateScans.length).toBe(0);
        expect(capturedFrame!.inFlightOps.size).toBe(0);
        expect(store.committedSeq).toBe(seqBefore);
        expect(store.txMutex.isLocked()).toBe(false);
        expect((await taskRepo.list(OWNER_A)).items.map((t) => t.title)).toEqual(["B0-v0"]);
      }
    });
  });
});
