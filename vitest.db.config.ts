import fs from "node:fs";
import path from "node:path";
import { defineConfig } from "vitest/config";

// Load only isolated test env files (never .env.local or .env.production) when present.
for (const envFile of [".env.test.local", ".env.test"]) {
  const fullPath = path.resolve(__dirname, envFile);
  if (fs.existsSync(fullPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(fullPath);
  }
}

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/integration/postgres/**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    clearMocks: true,
    restoreMocks: true,
  },
});
