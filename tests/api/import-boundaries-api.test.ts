import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const WORKSPACE_ROOT = process.cwd();

function listTypeScriptFiles(dirPath: string): string[] {
  const fullDir = path.join(WORKSPACE_ROOT, dirPath);
  if (!fs.existsSync(fullDir)) {
    return [];
  }
  const results: string[] = [];
  for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
    const absPath = path.join(fullDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listTypeScriptFiles(path.relative(WORKSPACE_ROOT, absPath)));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(absPath);
    }
  }
  return results.sort();
}

function collectImportedSpecifiers(absPath: string): string[] {
  const content = fs.readFileSync(absPath, "utf8");
  const info = ts.preProcessFile(content, true, true);
  return info.importedFiles.map((imp) => imp.fileName);
}

describe("WP-1E architecture boundaries & phase isolation", () => {
  it("verifies actual imports across all src/app/api/** and composition files respect ESLint layer rules", () => {
    const apiFiles = listTypeScriptFiles("src/app/api");
    expect(apiFiles.length).toBe(27);

    const allowedApiInternalPrefixes = [
      "@/app/api/",
      "@/services/",
      "@/agent/orchestrator/",
      "@/validation/",
      "@/domain/",
      "@/infrastructure/",
      "@/lib/",
    ];

    const forbiddenPatterns = [
      /^@\/repositories(\/|$)/,
      /^@\/agent\/models(\/|$)/,
      /^@\/agent\/tools(\/|$)/,
      /^@\/agent\/agents(\/|$)/,
      /^@\/components(\/|$)/,
      /^drizzle-orm(\/|$)/,
      /^drizzle-kit(\/|$)/,
      /^@supabase\//,
      /^pg(\/|$)/,
      /^@ai-sdk\//,
      /^openai(\/|$)/,
      /^@anthropic-ai\//,
      /^@google\/genai(\/|$)/,
      /^ioredis(\/|$)/,
      /^bullmq(\/|$)/,
    ];

    for (const file of apiFiles) {
      const specifiers = collectImportedSpecifiers(file);
      const rel = path.relative(WORKSPACE_ROOT, file);
      for (const spec of specifiers) {
        for (const forbidden of forbiddenPatterns) {
          expect(spec, `${rel} imports forbidden module ${spec}`).not.toMatch(forbidden);
        }
        if (spec.startsWith("@/")) {
          expect(
            allowedApiInternalPrefixes.some((prefix) => spec.startsWith(prefix)),
            `${rel} imports unapproved internal layer ${spec}`,
          ).toBe(true);
        }
        expect(
          spec.startsWith(".."),
          `${rel} should use alias imports instead of parent traversal, got ${spec}`,
        ).toBe(false);
      }
    }

    // Verify composition seam boundaries:
    // 1. default-orchestrator may import agent/*, domain, infrastructure, lib, validation — NOT services/ or repositories/
    const orchSpecs = collectImportedSpecifiers(
      path.join(WORKSPACE_ROOT, "src/agent/orchestrator/default-orchestrator.ts"),
    );
    for (const spec of orchSpecs) {
      expect(spec).not.toMatch(/^@\/services(\/|$)/);
      expect(spec).not.toMatch(/^@\/repositories(\/|$)/);
      expect(spec).not.toMatch(/^next(\/|$)/);
    }

    // 2. in-memory-runtime may import repositories & services — NOT agent/, app/api/, next
    const svcRuntimeSpecs = collectImportedSpecifiers(
      path.join(WORKSPACE_ROOT, "src/services/in-memory-runtime.ts"),
    );
    for (const spec of svcRuntimeSpecs) {
      expect(spec).not.toMatch(/^@\/agent(\/|$)/);
      expect(spec).not.toMatch(/^@\/app\/api(\/|$)/);
      expect(spec).not.toMatch(/^next(\/|$)/);
    }

    // 3. src/validation/api.ts may import zod, domain, validation, lib — NOT infrastructure/services/repositories/agent/app/api
    const valApiSpecs = collectImportedSpecifiers(
      path.join(WORKSPACE_ROOT, "src/validation/api.ts"),
    );
    for (const spec of valApiSpecs) {
      expect(spec).not.toMatch(/^@\/infrastructure(\/|$)/);
      expect(spec).not.toMatch(/^@\/services(\/|$)/);
      expect(spec).not.toMatch(/^@\/repositories(\/|$)/);
      expect(spec).not.toMatch(/^@\/agent(\/|$)/);
      expect(spec).not.toMatch(/^@\/app\/api(\/|$)/);
      expect(spec).not.toMatch(/^next(\/|$)/);
    }

    // 4. Confirm eslint.config.mjs preserves strict app-api boundary config
    const rawConfig = fs.readFileSync(path.join(WORKSPACE_ROOT, "eslint.config.mjs"), "utf8");
    expect(rawConfig).toContain("src/app/api/**/*.{ts,tsx}");
    expect(rawConfig).toContain("app-api");
  });

  it("enforces Phase 3 UI boundaries and forbids unapproved live LLM provider or worker packages", () => {
    const pkgJson = JSON.parse(
      fs.readFileSync(path.join(WORKSPACE_ROOT, "package.json"), "utf8"),
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = { ...(pkgJson.dependencies ?? {}), ...(pkgJson.devDependencies ?? {}) };

    // OD-010 approved for Gemini (@ai-sdk/google, @google/genai); other unapproved LLM/worker SDKs remain forbidden
    for (const forbiddenPkg of [
      "@ai-sdk/react",
      "@ai-sdk/openai",
      "@ai-sdk/anthropic",
      "openai",
      "@anthropic-ai/sdk",
      "ioredis",
      "bullmq",
    ]) {
      expect(allDeps[forbiddenPkg], `Forbidden dependency ${forbiddenPkg}`).toBeUndefined();
    }

    const uiFiles = [
      ...listTypeScriptFiles("src/components"),
      ...listTypeScriptFiles("src/lib/frontend"),
      ...listTypeScriptFiles("src/app").filter(
        (file) =>
          !path.relative(WORKSPACE_ROOT, file).startsWith(`src${path.sep}app${path.sep}api`),
      ),
    ];

    const forbiddenUiImports = [
      /^@\/repositories(\/|$)/,
      /^@\/services(\/|$)/,
      /^@\/agent(\/|$)/,
      /^@\/infrastructure(\/|$)/,
      /^@\/domain(\/|$)/,
      /^@\/validation(\/|$)/,
      /^@\/app\/api(\/|$)/,
      /^drizzle-orm(\/|$)/,
      /^drizzle-kit(\/|$)/,
      /^@supabase\//,
      /^pg(\/|$)/,
    ];

    for (const file of uiFiles) {
      const specifiers = collectImportedSpecifiers(file);
      const rel = path.relative(WORKSPACE_ROOT, file);
      for (const spec of specifiers) {
        for (const forbidden of forbiddenUiImports) {
          expect(spec, `${rel} imports forbidden backend/DB module ${spec}`).not.toMatch(forbidden);
        }
      }
    }

    expect(fs.existsSync(path.join(WORKSPACE_ROOT, "drizzle.config.ts"))).toBe(true);
    expect(fs.existsSync(path.join(WORKSPACE_ROOT, "drizzle"))).toBe(true);
  });
});
