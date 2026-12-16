import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  isoDateTimeSchema,
  nonEmptyTrimmedString,
  paginationLimitSchema,
  uuidSchema,
  validateWithSchema,
} from "@/validation/common";

describe("validation/common", () => {
  it("returns typed ValidationResult on success and structured issues on failure", () => {
    const schema = z.object({
      id: uuidSchema,
      title: nonEmptyTrimmedString(50),
      dueAt: isoDateTimeSchema.optional(),
      limit: paginationLimitSchema(20, 100),
    });

    const valid = validateWithSchema(schema, {
      id: "550e8400-e29b-41d4-a716-446655440000",
      title: "   Review WP-1A   ",
      dueAt: "2026-12-15T18:00:00+05:30",
      limit: "25",
    });

    expect(valid).toEqual({
      ok: true,
      data: {
        id: "550e8400-e29b-41d4-a716-446655440000",
        title: "Review WP-1A",
        dueAt: "2026-12-15T18:00:00+05:30",
        limit: 25,
      },
    });

    const invalid = validateWithSchema(schema, {
      id: "not-a-uuid",
      title: "   ",
      dueAt: "2026-12-15",
      limit: 500,
    });

    expect(invalid.ok).toBe(false);
    if (invalid.ok) {
      return;
    }

    expect(invalid.issues.map((issue) => issue.path)).toEqual(
      expect.arrayContaining(["id", "title", "dueAt", "limit"]),
    );
    for (const issue of invalid.issues) {
      expect(typeof issue.message).toBe("string");
      expect(typeof issue.code).toBe("string");
    }
  });

  it("uses $root path when root-level primitive validation fails", () => {
    const result = validateWithSchema(uuidSchema, "invalid");
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.issues[0]?.path).toBe("$root");
  });

  it("has zero imports from src/infrastructure/ or next", () => {
    const commonSource = readFileSync(
      path.resolve(process.cwd(), "src/validation/common.ts"),
      "utf8",
    );
    expect(commonSource).not.toMatch(/from\s+["'][^"']*infrastructure/);
    expect(commonSource).not.toMatch(/require\(["'][^"']*infrastructure/);
    expect(commonSource).not.toMatch(/from\s+["']next/);
  });
});
