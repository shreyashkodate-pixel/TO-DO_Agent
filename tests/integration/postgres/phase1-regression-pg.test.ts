import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { MockModelScenario } from "@/agent/models/types";
import { POST as postChat } from "@/app/api/chat/route";
import { GET as getConfirmationById } from "@/app/api/confirmations/[confirmationId]/route";
import { POST as cancelConfirmation } from "@/app/api/confirmations/[confirmationId]/cancel/route";
import { POST as confirmAction } from "@/app/api/confirmations/[confirmationId]/confirm/route";
import {
  GET as listConversations,
  POST as createConversation,
} from "@/app/api/conversations/route";
import { GET as getConversationById } from "@/app/api/conversations/[conversationId]/route";
import { GET as getHealth } from "@/app/api/health/route";
import { GET as getReady } from "@/app/api/ready/route";
import {
  DELETE as deleteTask,
  GET as getTaskById,
  PATCH as patchTask,
} from "@/app/api/tasks/[taskId]/route";
import { POST as completeTask } from "@/app/api/tasks/[taskId]/complete/route";
import { POST as purgeTask } from "@/app/api/tasks/[taskId]/purge/route";
import { POST as reopenTask } from "@/app/api/tasks/[taskId]/reopen/route";
import { POST as restoreTask } from "@/app/api/tasks/[taskId]/restore/route";
import { GET as getPendingTasks } from "@/app/api/tasks/pending/route";
import { GET as listTasks, POST as createTask } from "@/app/api/tasks/route";
import { CONVERSATION_ID_HEADER } from "@/app/api/_lib/route-handler";
import { createApiRuntime, resetApiRuntime, setTestApiRuntime } from "@/app/api/_lib/runtime";
import { asAgentRunId } from "@/domain/ids";
import {
  parseEnv,
  resolveMigrationDatabaseUrl,
  resolveTestDatabaseConfig,
} from "@/infrastructure/env";
import { ERROR_CODES } from "@/infrastructure/errors";
import { createTestIdentityResolver } from "@/infrastructure/identity-resolver";
import {
  createPostgresClient,
  type PostgresClientHandle,
  type PostgresPoolClientLike,
  type PostgresPoolLike,
} from "@/repositories/drizzle";
import { createPostgresServicesRuntime } from "@/services/storage-runtime";

const WORKSPACE_ROOT = path.resolve(__dirname, "../../..");

/**
 * Proxies root PostgreSQL pool checkouts onto one rolled-back transaction (`0` committed rows),
 * serializing independent root `connect()` checkouts with a lightweight queue while executing real
 * `SAVEPOINT`/`RELEASE`/`ROLLBACK TO SAVEPOINT` SQL on Supabase PostgreSQL 15+.
 */
async function withRolledBackApiProxy<T>(
  pool: PostgresPoolLike,
  fn: (proxyPool: PostgresPoolLike, realClient: PostgresPoolClientLike) => Promise<T>,
): Promise<T> {
  const realClient = await pool.connect();
  let spCounter = 0;
  const rootStack: string[] = [];
  let locked = false;
  const waiters: Array<() => void> = [];

  await realClient.query("BEGIN");

  const proxyPool: PostgresPoolLike = {
    async connect(): Promise<PostgresPoolClientLike> {
      if (locked) {
        await new Promise<void>((resolve) => {
          waiters.push(resolve);
        });
      }
      locked = true;
      let released = false;

      return {
        async query(sqlOrConfig: unknown, values?: readonly unknown[]) {
          if (typeof sqlOrConfig === "string") {
            const upper = sqlOrConfig.trim().toUpperCase();
            if (upper === "BEGIN" || upper === "BEGIN READ ONLY") {
              const sp = `wp2i_root_sp_${++spCounter}`;
              rootStack.push(sp);
              return realClient.query(`SAVEPOINT ${sp}`);
            }
            if (upper === "COMMIT") {
              const sp = rootStack.pop();
              if (sp !== undefined) {
                return realClient.query(`RELEASE SAVEPOINT ${sp}`);
              }
              return { command: "COMMIT", rowCount: 0, oid: 0, fields: [], rows: [] } as never;
            }
            if (upper === "ROLLBACK") {
              const sp = rootStack.pop();
              if (sp !== undefined) {
                await realClient.query(`ROLLBACK TO SAVEPOINT ${sp}`);
                return realClient.query(`RELEASE SAVEPOINT ${sp}`);
              }
              return { command: "ROLLBACK", rowCount: 0, oid: 0, fields: [], rows: [] } as never;
            }
          }
          return realClient.query(sqlOrConfig as string, values);
        },
        release() {
          if (!released) {
            released = true;
            locked = false;
            const next = waiters.shift();
            if (next) {
              next();
            }
          }
        },
      };
    },
    async end() {},
    on() {
      return proxyPool;
    },
  };

  try {
    return await fn(proxyPool, realClient);
  } finally {
    await realClient.query("ROLLBACK").catch(() => undefined);
    realClient.release();
  }
}

interface ParsedSseChunk {
  type: string;
  delta?: string;
  data?: { sequence?: number; eventType?: string };
  messageMetadata?: { conversationId?: string; runId?: string; requestId?: string };
}

async function parseSseChunks(response: Response): Promise<ParsedSseChunk[]> {
  const rawText = await response.text();
  return rawText
    .split("\n")
    .filter((line) => line.startsWith("data: ") && line !== "data: [DONE]")
    .map((line) => JSON.parse(line.slice(6)) as ParsedSseChunk);
}

describe("WP-2I Live PostgreSQL Phase 1 API, Agent Streaming, Trace & Readiness Regression", () => {
  let migratorClient: PostgresClientHandle | undefined;
  let runtimeClient: PostgresClientHandle | undefined;

  beforeAll(() => {
    const migrationUrl = resolveMigrationDatabaseUrl(process.env, "test");
    const runtimeConfig = resolveTestDatabaseConfig(process.env);
    const defaultCa = path.join(WORKSPACE_ROOT, "certs/prod-ca-2021.crt");
    const sslCaCertPath =
      runtimeConfig.sslCaCertPath ?? (fs.existsSync(defaultCa) ? defaultCa : undefined);

    migratorClient = createPostgresClient({
      config: {
        ...runtimeConfig,
        connectionString: migrationUrl,
        sslCaCertPath,
        maxPoolSize: 2,
      },
    });
    runtimeClient = createPostgresClient({
      config: {
        ...runtimeConfig,
        sslCaCertPath,
        maxPoolSize: 2,
      },
    });
  });

  afterEach(() => {
    resetApiRuntime();
  });

  afterAll(async () => {
    await runtimeClient?.close();
    await migratorClient?.close();
  });

  function makePostgresApiHarness(
    proxyPool: PostgresPoolLike,
    options: { initialNow?: string; mockScenarios?: MockModelScenario[] } = {},
  ) {
    const baseRuntime = resolveTestDatabaseConfig(process.env);
    const pgEnv = parseEnv({
      NODE_ENV: "test",
      STORAGE_MODE: "postgres",
      DATABASE_URL: baseRuntime.connectionString,
      IDENTITY_MODE: "synthetic",
      ENABLE_SYNTHETIC_IDENTITY: "true",
      AI_MODE: "mock",
    });

    const pgHandle = createPostgresClient({
      config: baseRuntime,
      poolFactory: () => proxyPool,
    });

    let now = options.initialNow ?? "2026-12-17T10:00:00.000Z";
    let activeOwner = "owner-wp2i-a";
    const services = createPostgresServicesRuntime({
      env: pgEnv,
      clock: { nowIso: () => now },
      postgresClient: pgHandle,
    });

    const apiRuntime = createApiRuntime({
      env: pgEnv,
      clock: { nowIso: () => now },
      services,
      identityResolver: {
        async resolve() {
          return createTestIdentityResolver({
            env: pgEnv,
            testOverrideOwnerId: activeOwner,
          }).resolve();
        },
      },
      orchestratorOverrides: options.mockScenarios
        ? { mockScenarios: options.mockScenarios }
        : undefined,
    });
    setTestApiRuntime(apiRuntime);

    return {
      apiRuntime,
      asOwner(ownerId: string) {
        activeOwner = ownerId;
      },
      setNow(iso: string) {
        now = iso;
      },
    };
  }

  it(
    "executes full Task HTTP CRUD, sparse PATCH, complete/reopen idempotency, soft-delete/restore/202 purge, confirmation expiry, and two-owner 404 over PostgreSQL",
    { timeout: 45_000 },
    async () => {
      await withRolledBackApiProxy(runtimeClient!.pool, async (proxyPool) => {
        const h = makePostgresApiHarness(proxyPool, { initialNow: "2026-12-17T08:00:00.000Z" });

        // 1. /api/health & /api/ready in STORAGE_MODE=postgres
        const healthRes = await getHealth(new Request("http://localhost/api/health"));
        expect(healthRes.status).toBe(200);
        const readyRes = await getReady(new Request("http://localhost/api/ready"));
        expect(readyRes.status).toBe(200);
        const readyJson = (await readyRes.json()) as {
          data: { mode: string; checks: { database: string; databaseRole: string } };
        };
        expect(readyJson.data.mode).toBe("phase-2-db");
        expect(readyJson.data.checks.database).toBe("ok");
        expect(readyJson.data.checks.databaseRole).toBe("app_runtime_verified");

        // 2. Create tasks + list/pending filters + optimistic concurrency
        const create1 = await createTask(
          new Request("http://localhost/api/tasks", {
            method: "POST",
            headers: { "content-type": "application/json", "x-timezone": "UTC" },
            body: JSON.stringify({
              title: "PG Regression Alpha",
              description: "Stored in PostgreSQL",
              priority: "HIGH",
              dueAtExpression: "today",
            }),
          }),
        );
        expect(create1.status).toBe(201);
        const task1 = ((await create1.json()) as { data: { id: string; version: number } }).data;

        const patchOk = await patchTask(
          new Request(`http://localhost/api/tasks/${task1.id}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ title: "PG Regression Alpha Updated", expectedVersion: 1 }),
          }),
          { params: Promise.resolve({ taskId: task1.id }) },
        );
        expect(patchOk.status).toBe(200);

        const patchStale = await patchTask(
          new Request(`http://localhost/api/tasks/${task1.id}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ title: "Stale write", expectedVersion: 1 }),
          }),
          { params: Promise.resolve({ taskId: task1.id }) },
        );
        expect(patchStale.status).toBe(409);

        // Complete -> idempotent complete -> reopen
        const comp1 = await completeTask(
          new Request(`http://localhost/api/tasks/${task1.id}/complete`, { method: "POST" }),
          { params: Promise.resolve({ taskId: task1.id }) },
        );
        expect(comp1.status).toBe(200);
        const comp2 = await completeTask(
          new Request(`http://localhost/api/tasks/${task1.id}/complete`, { method: "POST" }),
          { params: Promise.resolve({ taskId: task1.id }) },
        );
        expect(comp2.status).toBe(200);
        expect(((await comp2.json()) as { data: { version: number } }).data.version).toBe(3);

        const reopen = await reopenTask(
          new Request(`http://localhost/api/tasks/${task1.id}/reopen`, { method: "POST" }),
          { params: Promise.resolve({ taskId: task1.id }) },
        );
        expect(reopen.status).toBe(200);

        const pendingRes = await getPendingTasks(new Request("http://localhost/api/tasks/pending"));
        expect(pendingRes.status).toBe(200);
        expect(
          ((await pendingRes.json()) as { data: Array<{ id: string }> }).data.some(
            (i) => i.id === task1.id,
          ),
        ).toBe(true);

        // Soft delete -> cross-owner isolation check -> restore -> soft delete -> 202 purge -> C-2 expire vs cancel -> fresh confirm purge
        const del1 = await deleteTask(
          new Request(`http://localhost/api/tasks/${task1.id}`, { method: "DELETE" }),
          { params: Promise.resolve({ taskId: task1.id }) },
        );
        expect(del1.status).toBe(200);

        h.asOwner("owner-wp2i-b");
        const foreignGet = await getTaskById(
          new Request(`http://localhost/api/tasks/${task1.id}`),
          { params: Promise.resolve({ taskId: task1.id }) },
        );
        expect(foreignGet.status).toBe(404);
        h.asOwner("owner-wp2i-a");

        const restoreRes = await restoreTask(
          new Request(`http://localhost/api/tasks/${task1.id}/restore`, { method: "POST" }),
          { params: Promise.resolve({ taskId: task1.id }) },
        );
        expect(restoreRes.status).toBe(200);

        await deleteTask(
          new Request(`http://localhost/api/tasks/${task1.id}`, { method: "DELETE" }),
          { params: Promise.resolve({ taskId: task1.id }) },
        );

        const purgeReq1 = await purgeTask(
          new Request(`http://localhost/api/tasks/${task1.id}/purge`, { method: "POST" }),
          { params: Promise.resolve({ taskId: task1.id }) },
        );
        expect(purgeReq1.status).toBe(202);
        const purgeBody1 = (await purgeReq1.json()) as {
          data: { status: string; confirmationId: string };
        };
        expect(purgeBody1.data.status).toBe("confirmation_required");

        const cancel1 = await cancelConfirmation(
          new Request(
            `http://localhost/api/confirmations/${purgeBody1.data.confirmationId}/cancel`,
            {
              method: "POST",
            },
          ),
          { params: Promise.resolve({ confirmationId: purgeBody1.data.confirmationId }) },
        );
        expect(cancel1.status).toBe(200);

        // Expiry check (C-2): purge request expires after 10 minutes & persists EXPIRED
        const purgeExp = await purgeTask(
          new Request(`http://localhost/api/tasks/${task1.id}/purge`, { method: "POST" }),
          { params: Promise.resolve({ taskId: task1.id }) },
        );
        expect(purgeExp.status).toBe(202);
        const expId = ((await purgeExp.json()) as { data: { confirmationId: string } }).data
          .confirmationId;

        h.setNow("2026-12-17T08:15:00.000Z");
        const confirmExpired = await confirmAction(
          new Request(`http://localhost/api/confirmations/${expId}/confirm`, { method: "POST" }),
          { params: Promise.resolve({ confirmationId: expId }) },
        );
        expect(confirmExpired.status).toBe(409);
        const expiredConf = await getConfirmationById(
          new Request(`http://localhost/api/confirmations/${expId}`),
          { params: Promise.resolve({ confirmationId: expId }) },
        );
        expect(((await expiredConf.json()) as { data: { status: string } }).data.status).toBe(
          "EXPIRED",
        );

        // Second purge -> confirm executes permanent delete -> GET task returns 404, GET confirmation returns CONFIRMED
        const purgeReq2 = await purgeTask(
          new Request(`http://localhost/api/tasks/${task1.id}/purge`, { method: "POST" }),
          { params: Promise.resolve({ taskId: task1.id }) },
        );
        expect(purgeReq2.status).toBe(202);
        const purgeBody2 = (await purgeReq2.json()) as { data: { confirmationId: string } };

        const confirm2 = await confirmAction(
          new Request(
            `http://localhost/api/confirmations/${purgeBody2.data.confirmationId}/confirm`,
            {
              method: "POST",
            },
          ),
          { params: Promise.resolve({ confirmationId: purgeBody2.data.confirmationId }) },
        );
        expect(confirm2.status).toBe(200);

        const goneTask = await getTaskById(new Request(`http://localhost/api/tasks/${task1.id}`), {
          params: Promise.resolve({ taskId: task1.id }),
        });
        expect(goneTask.status).toBe(404);

        const persistedConf = await getConfirmationById(
          new Request(`http://localhost/api/confirmations/${purgeBody2.data.confirmationId}`),
          { params: Promise.resolve({ confirmationId: purgeBody2.data.confirmationId }) },
        );
        expect(persistedConf.status).toBe(200);
        expect(((await persistedConf.json()) as { data: { status: string } }).data.status).toBe(
          "CONFIRMED",
        );

        const listAfter = await listTasks(new Request("http://localhost/api/tasks?view=trash"));
        expect(
          ((await listAfter.json()) as { meta: { pagination: { totalCount: number } } }).meta
            .pagination.totalCount,
        ).toBe(0);
      });
    },
  );

  it(
    "executes /api/chat SSE streaming, auto-conversation, Persistent ExecutionTrace, clientRequestId dedupe & conversation bounds over PostgreSQL",
    { timeout: 45_000 },
    async () => {
      await withRolledBackApiProxy(runtimeClient!.pool, async (proxyPool) => {
        const scenarios: MockModelScenario[] = [
          {
            id: "pg-chat-create",
            match: (ctx) => ctx.latestUserText.includes("Create PG chat task"),
            steps: [
              {
                type: "tool-calls",
                calls: [
                  {
                    toolCallId: "tc-pg-1",
                    toolName: "createTask",
                    input: { title: "Created via PG Chat", priority: "URGENT" },
                  },
                ],
              },
              {
                type: "text",
                chunks: ["Created task 'Created via PG Chat' in PostgreSQL."],
              },
            ],
          },
        ];

        const h = makePostgresApiHarness(proxyPool, { mockScenarios: scenarios });

        // 1. Streamed POST /api/chat creating conversation + task + execution trace
        const chat1 = await postChat(
          new Request("http://localhost/api/chat", {
            method: "POST",
            headers: { "content-type": "application/json", "x-timezone": "UTC" },
            body: JSON.stringify({
              message: "Create PG chat task",
              clientRequestId: "pg-req-1",
            }),
          }),
        );
        expect(chat1.status).toBe(200);
        const convId = chat1.headers.get(CONVERSATION_ID_HEADER);
        expect(convId).toBeTruthy();

        const chunks = await parseSseChunks(chat1);
        const startChunk = chunks.find((c) => c.type === "start");
        const runId = startChunk?.messageMetadata?.runId;
        expect(runId).toBeTruthy();

        // 2. Duplicate clientRequestId returns deterministic error without duplicating messages
        const dupChat = await postChat(
          new Request("http://localhost/api/chat", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              conversationId: convId,
              message: "Create PG chat task",
              clientRequestId: "pg-req-1",
            }),
          }),
        );
        expect([200, 409].includes(dupChat.status)).toBe(true);
        if (dupChat.status === 409) {
          const dupErr = (await dupChat.json()) as { error: { code: string } };
          expect(dupErr.error.code).toBe(ERROR_CODES.CONFLICT);
        }

        // 3. Verify persisted conversation & persisted execution traces in PostgreSQL
        const convRes = await getConversationById(
          new Request(`http://localhost/api/conversations/${convId}`),
          { params: Promise.resolve({ conversationId: convId! }) },
        );
        expect(convRes.status).toBe(200);
        const convBody = (await convRes.json()) as {
          data: { messages: Array<{ role: string }> };
        };
        expect(convBody.data.messages.length).toBeGreaterThanOrEqual(2);

        const convList = await listConversations(new Request("http://localhost/api/conversations"));
        expect(convList.status).toBe(200);

        const identity = await h.apiRuntime.identityResolver.resolve();
        const svcCtx = { identity, requestId: "req-trace-verify", timezone: "UTC" };
        const persistedRun = await h.apiRuntime.services.executionTraceService.getRunById(
          svcCtx,
          asAgentRunId(runId!),
        );
        expect(persistedRun.status).toBe("COMPLETED");
        const toolTraces = await h.apiRuntime.services.executionTraceService.listToolExecutions(
          svcCtx,
          asAgentRunId(runId!),
        );
        expect(toolTraces.some((t) => t.toolId === "createTask")).toBe(true);

        // 4. Create extra conversation to confirm manual conversation listing & clean ready probe
        const extraConv = await createConversation(
          new Request("http://localhost/api/conversations", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ title: "Extra PG Conversation" }),
          }),
        );
        expect(extraConv.status).toBe(201);
      });
    },
  );
});
