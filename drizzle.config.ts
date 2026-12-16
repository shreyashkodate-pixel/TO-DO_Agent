import { defineConfig } from "drizzle-kit";

const migrationUrl = process.env.DATABASE_DIRECT_URL_TEST ?? process.env.DATABASE_DIRECT_URL ?? "";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/repositories/drizzle/schema.ts",
  out: "./drizzle",
  strict: true,
  verbose: true,
  dbCredentials: {
    url: migrationUrl,
  },
});
