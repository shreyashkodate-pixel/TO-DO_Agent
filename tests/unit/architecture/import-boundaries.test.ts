import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint();

async function lintVirtualFile(filePath: string, code: string) {
  const results = await eslint.lintText(code, { filePath });
  return results[0]?.messages ?? [];
}

const FORBIDDEN_DB_IMPORTS = [
  {
    pkg: "drizzle-orm",
    statement: 'import { pgTable } from "drizzle-orm";\nexport const x = pgTable;\n',
  },
  {
    pkg: "drizzle-kit",
    statement: 'import { defineConfig } from "drizzle-kit";\nexport const x = defineConfig;\n',
  },
  {
    pkg: "@supabase/*",
    statement:
      'import { createClient } from "@supabase/supabase-js";\nexport const x = createClient;\n',
  },
  { pkg: "pg", statement: 'import { Pool } from "pg";\nexport const x = Pool;\n' },
];

const ALL_TWELVE_LAYERS: Array<{ layer: string; sampleFile: string }> = [
  { layer: "domain", sampleFile: "src/domain/sample.ts" },
  { layer: "validation", sampleFile: "src/validation/sample.ts" },
  { layer: "lib", sampleFile: "src/lib/sample.ts" },
  { layer: "infrastructure", sampleFile: "src/infrastructure/sample.ts" },
  { layer: "repositories", sampleFile: "src/repositories/sample.ts" },
  { layer: "services", sampleFile: "src/services/sample.ts" },
  { layer: "agent/tools", sampleFile: "src/agent/tools/sample.ts" },
  { layer: "agent/agents", sampleFile: "src/agent/agents/sample.ts" },
  { layer: "agent/orchestrator", sampleFile: "src/agent/orchestrator/sample.ts" },
  { layer: "agent/models", sampleFile: "src/agent/models/sample.ts" },
  { layer: "app/api", sampleFile: "src/app/api/sample.ts" },
  { layer: "app-ui", sampleFile: "src/app/sample-page.tsx" },
  { layer: "components", sampleFile: "src/components/sample.tsx" },
  { layer: "lib-frontend", sampleFile: "src/lib/frontend/sample.ts" },
];

describe("import-boundaries (Revision 6 §3.2 & §3.3)", () => {
  it("allows valid §3.2 layer imports across all 12 layers", async () => {
    const validCases: Array<{ filePath: string; code: string }> = [
      {
        filePath: "src/domain/sample.ts",
        code: 'import { z } from "zod";\nimport { helper } from "@/lib/util";\nexport const v = { z, helper };\n',
      },
      {
        filePath: "src/validation/sample.ts",
        code: 'import { z } from "zod";\nimport type { Task } from "@/domain/task";\nimport { helper } from "@/lib/util";\nexport const v = { z, helper };\nexport type T = Task;\n',
      },
      {
        filePath: "src/lib/sample.ts",
        code: 'import type { Task } from "@/domain/task";\nexport type T = Task;\n',
      },
      {
        filePath: "src/infrastructure/sample.ts",
        code: 'import { validateWithSchema } from "@/validation/common";\nimport type { Task } from "@/domain/task";\nimport { helper } from "@/lib/util";\nexport const v = { validateWithSchema, helper };\nexport type T = Task;\n',
      },
      {
        filePath: "src/repositories/sample.ts",
        code: 'import { AppError } from "@/infrastructure/errors";\nimport type { Task } from "@/domain/task";\nimport { helper } from "@/lib/util";\nexport const v = { AppError, helper };\nexport type T = Task;\n',
      },
      {
        filePath: "src/repositories/drizzle/sample.ts",
        code: 'import { eq } from "drizzle-orm";\nimport { Pool } from "pg";\nimport { AppError } from "@/infrastructure/errors";\nimport type { Task } from "@/domain/task";\nimport type { TaskRepository } from "@/repositories/task-repository";\nimport { helper } from "@/lib/util";\nexport const v = { eq, Pool, AppError, helper };\nexport type T = Task;\nexport type R = TaskRepository;\n',
      },
      {
        filePath: "src/services/sample.ts",
        code: 'import type { TaskRepository } from "@/repositories/task-repository";\nimport { AppError } from "@/infrastructure/errors";\nimport { validateWithSchema } from "@/validation/common";\nimport type { Task } from "@/domain/task";\nexport const v = { AppError, validateWithSchema };\nexport type R = TaskRepository;\nexport type T = Task;\n',
      },
      {
        filePath: "src/agent/tools/sample.ts",
        code: 'import type { TaskService } from "@/services/task-service";\nimport { validateWithSchema } from "@/validation/common";\nimport { AppError } from "@/infrastructure/errors";\nexport const v = { validateWithSchema, AppError };\nexport type S = TaskService;\n',
      },
      {
        filePath: "src/agent/agents/sample.ts",
        code: 'import { streamText } from "ai";\nimport { executeTool } from "@/agent/tools/engine";\nimport { getModel } from "@/agent/models/factory";\nimport { validateWithSchema } from "@/validation/common";\nimport { AppError } from "@/infrastructure/errors";\nexport const v = { streamText, executeTool, getModel, validateWithSchema, AppError };\n',
      },
      {
        filePath: "src/agent/orchestrator/sample.ts",
        code: 'import { streamText } from "ai";\nimport type { ConversationHistoryPort } from "@/domain/ports/conversation-history";\nimport { taskAgent } from "@/agent/agents/task-agent";\nimport { executeTool } from "@/agent/tools/engine";\nimport { getModel } from "@/agent/models/factory";\nimport { AppError } from "@/infrastructure/errors";\nexport const v = { streamText, taskAgent, executeTool, getModel, AppError };\nexport type P = ConversationHistoryPort;\n',
      },
      {
        filePath: "src/agent/models/sample.ts",
        code: 'import { streamText } from "ai";\nimport { AppError } from "@/infrastructure/errors";\nimport type { ModelConfig } from "@/domain/model";\nexport const v = { streamText, AppError };\nexport type M = ModelConfig;\n',
      },
      {
        filePath: "src/app/api/sample.ts",
        code: 'import { NextResponse } from "next/server";\nimport { orchestrate } from "@/agent/orchestrator/main";\nimport { createTaskService } from "@/services/task-service";\nimport { buildSuccessEnvelope } from "@/infrastructure/response";\nexport const v = { NextResponse, orchestrate, createTaskService, buildSuccessEnvelope };\n',
      },
      {
        filePath: "src/components/sample.tsx",
        code: 'import { formatDate } from "@/lib/date";\nexport const v = formatDate;\n',
      },
      {
        filePath: "src/app/sample-page.tsx",
        code: 'import Link from "next/link";\nimport { formatDate } from "@/lib/date";\nexport const v = { Link, formatDate };\n',
      },
      {
        filePath: "src/lib/frontend/sample.ts",
        code: 'import { formatDate } from "@/lib/date";\nexport const v = formatDate;\n',
      },
    ];

    for (const testCase of validCases) {
      const messages = await lintVirtualFile(testCase.filePath, testCase.code);
      expect(messages, `Unexpected lint messages in ${testCase.filePath}`).toEqual([]);
    }
  }, 15_000);

  it("forbids drizzle-orm, drizzle-kit, @supabase/*, and pg across all non-Drizzle layers (including in-memory repositories)", async () => {
    const layers = [
      ...ALL_TWELVE_LAYERS,
      { layer: "repositories/in-memory", sampleFile: "src/repositories/in-memory/sample.ts" },
    ];
    for (const { layer, sampleFile } of layers) {
      for (const dbImport of FORBIDDEN_DB_IMPORTS) {
        const messages = await lintVirtualFile(sampleFile, dbImport.statement);
        const errors = messages.filter((msg) => msg.severity === 2);
        expect(
          errors.length,
          `Expected ESLint error when ${layer} (${sampleFile}) imports ${dbImport.pkg}`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it("forbids drizzle-kit and @supabase/* inside src/repositories/drizzle/** while allowing drizzle-orm and pg", async () => {
    for (const dbImport of FORBIDDEN_DB_IMPORTS.filter(
      (item) => item.pkg === "drizzle-kit" || item.pkg === "@supabase/*",
    )) {
      const messages = await lintVirtualFile(
        "src/repositories/drizzle/sample.ts",
        dbImport.statement,
      );
      const errors = messages.filter((msg) => msg.severity === 2);
      expect(
        errors.length,
        `Expected ESLint error when repositories/drizzle imports ${dbImport.pkg}`,
      ).toBeGreaterThan(0);
    }
  });

  it("enforces all layer-coupling prohibitions from §3.2 and §3.3", async () => {
    const forbiddenLayerEdges: Array<{
      description: string;
      filePath: string;
      code: string;
    }> = [
      {
        description: "domain importing infrastructure",
        filePath: "src/domain/sample.ts",
        code: 'import { getEnv } from "@/infrastructure/env";\nexport const v = getEnv;\n',
      },
      {
        description: "validation importing infrastructure",
        filePath: "src/validation/sample.ts",
        code: 'import { AppError } from "@/infrastructure/errors";\nexport const v = AppError;\n',
      },
      {
        description: "lib importing infrastructure",
        filePath: "src/lib/sample.ts",
        code: 'import { createLogger } from "@/infrastructure/logger";\nexport const v = createLogger;\n',
      },
      {
        description: "infrastructure importing NextResponse from next/server",
        filePath: "src/infrastructure/sample.ts",
        code: 'import { NextResponse } from "next/server";\nexport const v = NextResponse;\n',
      },
      {
        description: "infrastructure importing repositories",
        filePath: "src/infrastructure/sample.ts",
        code: 'import type { TaskRepository } from "@/repositories/task";\nexport type R = TaskRepository;\n',
      },
      {
        description: "repositories importing services",
        filePath: "src/repositories/sample.ts",
        code: 'import type { TaskService } from "@/services/task";\nexport type S = TaskService;\n',
      },
      {
        description: "services importing agent/orchestrator",
        filePath: "src/services/sample.ts",
        code: 'import { orchestrate } from "@/agent/orchestrator/main";\nexport const v = orchestrate;\n',
      },
      {
        description: "agent/tools importing repositories",
        filePath: "src/agent/tools/sample.ts",
        code: 'import type { TaskRepository } from "@/repositories/task";\nexport type R = TaskRepository;\n',
      },
      {
        description: "agent/agents importing services",
        filePath: "src/agent/agents/sample.ts",
        code: 'import type { TaskService } from "@/services/task";\nexport type S = TaskService;\n',
      },
      {
        description: "agent/agents importing repositories",
        filePath: "src/agent/agents/sample.ts",
        code: 'import type { TaskRepository } from "@/repositories/task";\nexport type R = TaskRepository;\n',
      },
      {
        description: "agent/orchestrator importing services",
        filePath: "src/agent/orchestrator/sample.ts",
        code: 'import type { ConversationService } from "@/services/conversation";\nexport type C = ConversationService;\n',
      },
      {
        description: "agent/orchestrator importing repositories",
        filePath: "src/agent/orchestrator/sample.ts",
        code: 'import type { ConversationRepository } from "@/repositories/conversation";\nexport type R = ConversationRepository;\n',
      },
      {
        description: "agent/models importing services",
        filePath: "src/agent/models/sample.ts",
        code: 'import type { TaskService } from "@/services/task";\nexport type S = TaskService;\n',
      },
      {
        description: "agent/models importing repositories",
        filePath: "src/agent/models/sample.ts",
        code: 'import type { TaskRepository } from "@/repositories/task";\nexport type R = TaskRepository;\n',
      },
      {
        description: "app/api importing repositories",
        filePath: "src/app/api/sample.ts",
        code: 'import type { TaskRepository } from "@/repositories/task";\nexport type R = TaskRepository;\n',
      },
      {
        description: "app/api importing repositories/drizzle",
        filePath: "src/app/api/sample.ts",
        code: 'import { createPostgresClient } from "@/repositories/drizzle/client";\nexport const v = createPostgresClient;\n',
      },
      {
        description: "repositories/drizzle importing services",
        filePath: "src/repositories/drizzle/sample.ts",
        code: 'import type { TaskService } from "@/services/task";\nexport type S = TaskService;\n',
      },
      {
        description: "repositories/drizzle importing next/server",
        filePath: "src/repositories/drizzle/sample.ts",
        code: 'import { NextResponse } from "next/server";\nexport const v = NextResponse;\n',
      },
      {
        description: "components (synthetic) importing infrastructure",
        filePath: "src/components/sample.tsx",
        code: 'import { getEnv } from "@/infrastructure/env";\nexport const v = getEnv;\n',
      },
      {
        description: "components (synthetic) importing services",
        filePath: "src/components/sample.tsx",
        code: 'import type { TaskService } from "@/services/task";\nexport type S = TaskService;\n',
      },
      {
        description: "components (synthetic) importing repositories",
        filePath: "src/components/sample.tsx",
        code: 'import type { TaskRepository } from "@/repositories/task";\nexport type R = TaskRepository;\n',
      },
      {
        description: "components (synthetic) importing agent",
        filePath: "src/components/sample.tsx",
        code: 'import { orchestrate } from "@/agent/orchestrator/main";\nexport const v = orchestrate;\n',
      },
      {
        description: "app-ui importing services",
        filePath: "src/app/sample-page.tsx",
        code: 'import type { TaskService } from "@/services/task";\nexport type S = TaskService;\n',
      },
      {
        description: "app-ui importing repositories",
        filePath: "src/app/sample-page.tsx",
        code: 'import type { TaskRepository } from "@/repositories/task";\nexport type R = TaskRepository;\n',
      },
      {
        description: "lib-frontend importing infrastructure",
        filePath: "src/lib/frontend/sample.ts",
        code: 'import { getEnv } from "@/infrastructure/env";\nexport const v = getEnv;\n',
      },
    ];

    for (const edge of forbiddenLayerEdges) {
      const messages = await lintVirtualFile(edge.filePath, edge.code);
      const errors = messages.filter((msg) => msg.severity === 2);
      expect(errors.length, `Expected ESLint error for: ${edge.description}`).toBeGreaterThan(0);
    }
  });
});
