import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asConversationId, asOwnerId } from "@/domain/ids";
import { resolveMigrationDatabaseUrl, resolveTestDatabaseConfig } from "@/infrastructure/env";
import {
  createDrizzleRepositories,
  createPostgresClient,
  type PostgresClientHandle,
  type PostgresPoolClientLike,
  type PostgresPoolLike,
} from "@/repositories/drizzle";

const WORKSPACE_ROOT = path.resolve(__dirname, "../../..");

interface ExplainNode {
  readonly "Node Type": string;
  readonly "Index Name"?: string;
  readonly "Actual Rows"?: number;
  readonly "Shared Hit Blocks"?: number;
  readonly "Shared Read Blocks"?: number;
  readonly Plans?: readonly ExplainNode[];
}

interface ExplainJsonEnvelope {
  readonly Plan: ExplainNode;
  readonly "Planning Time": number;
  readonly "Execution Time": number;
}

function collectNodes(node: ExplainNode, out: string[] = []): string[] {
  const label = node["Index Name"]
    ? `${node["Node Type"]}(${node["Index Name"]})`
    : node["Node Type"];
  out.push(label);
  for (const child of node.Plans ?? []) {
    collectNodes(child, out);
  }
  return out;
}

function summarizeLatencies(samplesMs: readonly number[]) {
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const p50 = sorted[Math.floor((sorted.length - 1) * 0.5)] ?? 0;
  const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  return {
    samples: sorted.length,
    p50Ms: Number(p50.toFixed(2)),
    p95Ms: Number(p95.toFixed(2)),
    maxMs: Number(max.toFixed(2)),
  };
}

describe("WP-2J Live PostgreSQL EXPLAIN (ANALYZE, BUFFERS), Index Verification & Latency Audit", () => {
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

  afterAll(async () => {
    await runtimeClient?.close();
    await migratorClient?.close();
  });

  it(
    "captures EXPLAIN (ANALYZE, BUFFERS) plans under app_runtime RLS and repository p50/p95/max latencies inside a rolled-back batch (0 committed rows)",
    { timeout: 90_000 },
    async () => {
      const realClient = await runtimeClient!.pool.connect();
      const ownerA = asOwnerId("owner-wp2j-a");
      const ownerB = asOwnerId("owner-wp2j-b");
      let spSeq = 0;
      const spStack: string[] = [];

      const convId = asConversationId(crypto.randomUUID());
      const runId = crypto.randomUUID();
      const pendingId = crypto.randomUUID();
      const now = new Date("2026-12-17T10:00:00.000Z");

      try {
        await realClient.query("BEGIN");

        // Verify all 6 P0 table indexes exist in pg_indexes before running plans
        const indexRes = await realClient.query<{ tablename: string; indexname: string }>(
          `SELECT tablename, indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY tablename, indexname`,
        );
        const indexNames = new Set(indexRes.rows.map((r) => r.indexname));
        for (const expectedIdx of [
          "tasks_active_created_idx",
          "tasks_owner_deleted_status_updated_idx",
          "tasks_due_asc_idx",
          "tasks_due_desc_idx",
          "tasks_scheduled_start_idx",
          "tasks_parent_task_idx",
          "conversations_owner_updated_idx",
          "messages_client_req_idempotency_uq",
          "messages_owner_conv_created_idx",
          "pending_actions_owner_status_expires_idx",
          "agent_runs_owner_conv_started_idx",
          "tool_executions_owner_run_step_idx",
        ]) {
          expect(indexNames.has(expectedIdx)).toBe(true);
        }

        // Seed representative synthetic batch via SQL inside the rolled-back tx:
        // 240 active tasks + 30 completed + 30 soft-deleted for ownerA, plus 50 tasks for ownerB
        await realClient.query(
          `INSERT INTO public.tasks (id, owner_id, title, description, status, priority, due_at, scheduled_start_at, completed_at, deleted_at, created_at, updated_at, version)
           SELECT
             gen_random_uuid(),
             CASE WHEN g <= 300 THEN $1 ELSE $2 END,
             'Perf Bench Task #' || g || CASE WHEN g % 10 = 0 THEN ' alpha-keyword' ELSE '' END,
             'Benchmark description for query plan verification #' || g,
             CASE
               WHEN g BETWEEN 241 AND 270 THEN 'COMPLETED'::task_status
               WHEN g % 3 = 0 THEN 'IN_PROGRESS'::task_status
               ELSE 'TODO'::task_status
             END,
             CASE WHEN g % 4 = 0 THEN 'HIGH'::task_priority ELSE 'MEDIUM'::task_priority END,
             CASE WHEN g % 5 = 0 THEN $3::timestamptz + ((g % 14) || ' days')::interval ELSE $3::timestamptz END,
             CASE WHEN g % 2 = 0 THEN $3::timestamptz ELSE NULL END,
             CASE WHEN g BETWEEN 241 AND 270 THEN $3::timestamptz ELSE NULL END,
             CASE WHEN g BETWEEN 271 AND 300 THEN $3::timestamptz ELSE NULL END,
             $3::timestamptz - (g || ' minutes')::interval,
             $3::timestamptz - (g || ' minutes')::interval,
             1
           FROM generate_series(1, 350) AS g`,
          [ownerA, ownerB, now.toISOString()],
        );

        await realClient.query(
          `INSERT INTO public.conversations (id, owner_id, title, created_at, updated_at) VALUES ($1, $2, 'WP-2J Perf Conv', $3, $3)`,
          [convId, ownerA, now.toISOString()],
        );

        await realClient.query(
          `INSERT INTO public.messages (id, conversation_id, owner_id, role, parts, parts_schema_version, client_request_id, created_at)
           SELECT
             gen_random_uuid(),
             $1,
             $2,
             CASE WHEN g % 2 = 0 THEN 'assistant'::message_role ELSE 'user'::message_role END,
             jsonb_build_array(jsonb_build_object('type', 'text', 'text', 'Msg ' || g)),
             1,
             CASE WHEN g % 2 = 1 THEN 'req-wp2j-' || g ELSE NULL END,
             $3::timestamptz + (g || ' seconds')::interval
           FROM generate_series(1, 60) AS g`,
          [convId, ownerA, now.toISOString()],
        );

        await realClient.query(
          `INSERT INTO public.pending_actions (id, owner_id, conversation_id, action_type, resource_type, resource_id, summary, payload, status, created_at, expires_at)
           VALUES ($1, $2, $3, 'TASK_PURGE', 'task', gen_random_uuid(), 'Purge bench task', '{"reason":"bench"}'::jsonb, 'PENDING', $4, $5)`,
          [
            pendingId,
            ownerA,
            convId,
            now.toISOString(),
            new Date(now.getTime() + 600_000).toISOString(),
          ],
        );

        await realClient.query(
          `INSERT INTO public.agent_runs (id, owner_id, conversation_id, request_id, status, step_count, started_at, completed_at)
           VALUES ($1, $2, $3, 'req-agent-bench', 'COMPLETED', 2, $4, $4)`,
          [runId, ownerA, convId, now.toISOString()],
        );

        await realClient.query(
          `INSERT INTO public.tool_executions (id, run_id, owner_id, agent_id, agent_version, tool_id, tool_version, step_index, status, redacted_args_summary, duration_ms, created_at)
           SELECT
             gen_random_uuid(),
             $1,
             $2,
             'task-agent',
             '1.0.0',
             'createTask',
             '1.0.0',
             g - 1,
             'COMPLETED',
             '{}'::jsonb,
             12,
             $3::timestamptz
           FROM generate_series(1, 20) AS g`,
          [runId, ownerA, now.toISOString()],
        );

        // Run EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) strictly under app_runtime + RLS GUC inside SAVEPOINT
        const explainSpecs: Array<{
          readonly name: string;
          readonly sql: string;
          readonly params: readonly unknown[];
        }> = [
          {
            name: "tasks_inbox",
            sql: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                  SELECT id, title, status, priority, due_at, created_at
                  FROM public.tasks
                  WHERE owner_id = $1 AND deleted_at IS NULL AND status <> 'COMPLETED'
                  ORDER BY created_at DESC, id ASC
                  LIMIT 20`,
            params: [ownerA],
          },
          {
            name: "tasks_today",
            sql: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                  SELECT id, title, due_at
                  FROM public.tasks
                  WHERE owner_id = $1 AND deleted_at IS NULL AND due_at >= $2 AND due_at < $3
                  ORDER BY due_at ASC NULLS LAST, id ASC
                  LIMIT 20`,
            params: [ownerA, "2026-12-17T00:00:00.000Z", "2026-12-18T00:00:00.000Z"],
          },
          {
            name: "tasks_upcoming",
            sql: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                  SELECT id, title, due_at
                  FROM public.tasks
                  WHERE owner_id = $1 AND deleted_at IS NULL AND due_at >= $2
                  ORDER BY due_at ASC NULLS LAST, id ASC
                  LIMIT 20`,
            params: [ownerA, "2026-12-17T00:00:00.000Z"],
          },
          {
            name: "tasks_completed",
            sql: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                  SELECT id, title, completed_at
                  FROM public.tasks
                  WHERE owner_id = $1 AND deleted_at IS NULL AND status = 'COMPLETED'
                  ORDER BY updated_at DESC, id ASC
                  LIMIT 20`,
            params: [ownerA],
          },
          {
            name: "tasks_trash",
            sql: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                  SELECT id, title, deleted_at
                  FROM public.tasks
                  WHERE owner_id = $1 AND deleted_at IS NOT NULL
                  ORDER BY updated_at DESC, id ASC
                  LIMIT 20`,
            params: [ownerA],
          },
          {
            name: "tasks_search_sort",
            sql: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                  SELECT id, title, priority, due_at
                  FROM public.tasks
                  WHERE owner_id = $1 AND deleted_at IS NULL AND (title ILIKE $2 OR description ILIKE $2)
                  ORDER BY due_at ASC NULLS LAST, id ASC
                  LIMIT 20`,
            params: [ownerA, "%alpha-keyword%"],
          },
          {
            name: "messages_bounded_30",
            sql: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                  SELECT id, role, parts, created_at
                  FROM public.messages
                  WHERE owner_id = $1 AND conversation_id = $2
                  ORDER BY created_at DESC, id DESC
                  LIMIT 30`,
            params: [ownerA, convId],
          },
          {
            name: "messages_client_request_dedupe",
            sql: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                  SELECT id
                  FROM public.messages
                  WHERE owner_id = $1 AND conversation_id = $2 AND client_request_id = $3 AND role = 'user'
                  LIMIT 1`,
            params: [ownerA, convId, "req-wp2j-11"],
          },
          {
            name: "pending_actions_expiry_lookup",
            sql: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                  SELECT id, status, expires_at
                  FROM public.pending_actions
                  WHERE owner_id = $1 AND status = 'PENDING' AND expires_at > $2
                  ORDER BY expires_at ASC
                  LIMIT 20`,
            params: [ownerA, now.toISOString()],
          },
          {
            name: "tool_executions_trace_history",
            sql: `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                  SELECT id, step_index, tool_id, status, duration_ms
                  FROM public.tool_executions
                  WHERE owner_id = $1 AND run_id = $2
                  ORDER BY step_index ASC, created_at ASC`,
            params: [ownerA, runId],
          },
        ];

        const explainResults: Array<{
          readonly name: string;
          readonly executionTimeMs: number;
          readonly planningTimeMs: number;
          readonly actualRows: number;
          readonly nodes: readonly string[];
        }> = [];

        await realClient.query("SAVEPOINT wp2j_explain_sp");
        await realClient.query(`SET LOCAL ROLE "app_runtime"`);
        await realClient.query(`SELECT set_config('app.current_owner_id', $1, true)`, [ownerA]);

        for (const spec of explainSpecs) {
          const res = await realClient.query<{ "QUERY PLAN": ExplainJsonEnvelope[] }>(
            spec.sql,
            spec.params,
          );
          const env = res.rows[0]?.["QUERY PLAN"]?.[0];
          expect(env).toBeDefined();
          explainResults.push({
            name: spec.name,
            executionTimeMs: Number(env!["Execution Time"].toFixed(3)),
            planningTimeMs: Number(env!["Planning Time"].toFixed(3)),
            actualRows: env!.Plan["Actual Rows"] ?? 0,
            nodes: collectNodes(env!.Plan),
          });
          expect(env!["Execution Time"]).toBeLessThan(100);
        }

        await realClient.query("ROLLBACK TO SAVEPOINT wp2j_explain_sp");
        await realClient.query("RELEASE SAVEPOINT wp2j_explain_sp");

        // Measure round-trip Drizzle repository latency over pooled transaction proxy (5 samples per path)
        const proxyClient: PostgresPoolClientLike = {
          async query(sqlOrConfig: unknown, values?: readonly unknown[]) {
            if (typeof sqlOrConfig === "string") {
              const upper = sqlOrConfig.trim().toUpperCase();
              if (upper === "BEGIN" || upper === "BEGIN READ ONLY") {
                const sp = `wp2j_lat_${++spSeq}`;
                spStack.push(sp);
                return realClient.query(`SAVEPOINT ${sp}`);
              }
              if (upper === "COMMIT") {
                const sp = spStack.pop();
                if (sp) {
                  return realClient.query(`RELEASE SAVEPOINT ${sp}`);
                }
                return { command: "COMMIT", rowCount: 0, oid: 0, fields: [], rows: [] } as never;
              }
              if (upper === "ROLLBACK") {
                const sp = spStack.pop();
                if (sp) {
                  await realClient.query(`ROLLBACK TO SAVEPOINT ${sp}`);
                  return realClient.query(`RELEASE SAVEPOINT ${sp}`);
                }
                return { command: "ROLLBACK", rowCount: 0, oid: 0, fields: [], rows: [] } as never;
              }
            }
            return realClient.query(sqlOrConfig as string, values);
          },
          release() {},
        };
        const proxyPool: PostgresPoolLike = {
          async connect() {
            return proxyClient;
          },
          async end() {},
          on() {
            return proxyPool;
          },
        };
        const proxyHandle = createPostgresClient({
          config: resolveTestDatabaseConfig(process.env),
          poolFactory: () => proxyPool,
        });
        const repos = createDrizzleRepositories(proxyHandle);
        const taskRepo = repos.taskRepository;
        const convRepo = repos.conversationRepository;
        const pendingRepo = repos.pendingActionRepository;
        const runRepo = repos.agentRunRepository;

        const timeSamples = async (fn: () => Promise<unknown>, count = 5) => {
          const samples: number[] = [];
          for (let i = 0; i < count; i++) {
            const t0 = performance.now();
            await fn();
            samples.push(performance.now() - t0);
          }
          return summarizeLatencies(samples);
        };

        const latencyReport = {
          listInbox: await timeSamples(() =>
            taskRepo.list(ownerA, {
              view: "inbox",
              excludeCompleted: true,
              limit: 20,
              sortBy: "createdAt",
              sortOrder: "desc",
            }),
          ),
          listToday: await timeSamples(() =>
            taskRepo.list(ownerA, {
              view: "today",
              timezone: "UTC",
              limit: 20,
              sortBy: "dueAt",
              sortOrder: "asc",
            }),
          ),
          listSearch: await timeSamples(() =>
            taskRepo.list(ownerA, { search: "alpha-keyword", limit: 20 }),
          ),
          listConversationMessages: await timeSamples(() =>
            convRepo.listMessages(ownerA, convId, { limit: 30 }),
          ),
          findPendingAction: await timeSamples(() =>
            pendingRepo.findById(ownerA, pendingId as never),
          ),
          listToolExecutions: await timeSamples(() =>
            runRepo.listToolExecutionsByRun(ownerA, runId as never),
          ),
        };

        console.log(`[WP-2J-PERF] ${JSON.stringify({ explainResults, latencyReport })}`);

        expect(latencyReport.listInbox.maxMs).toBeLessThan(15_000);
        expect(latencyReport.listConversationMessages.maxMs).toBeLessThan(15_000);
      } finally {
        await realClient.query("ROLLBACK").catch(() => undefined);
        realClient.release();
      }

      // Confirm 0 committed leftover rows across all 6 P0 tables
      const verifyClient = await migratorClient!.pool.connect();
      try {
        await verifyClient.query("BEGIN READ ONLY");
        for (const table of [
          "tasks",
          "conversations",
          "messages",
          "pending_actions",
          "agent_runs",
          "tool_executions",
        ]) {
          const countRes = await verifyClient.query<{ cnt: string }>(
            `SELECT count(*)::text AS cnt FROM public.${table}`,
          );
          expect(Number(countRes.rows[0]?.cnt ?? -1)).toBe(0);
        }
      } finally {
        await verifyClient.query("ROLLBACK").catch(() => undefined);
        verifyClient.release();
      }
    },
  );
});
