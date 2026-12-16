import { z } from "zod";

export interface ValidationIssueDetail {
  path: string;
  message: string;
  code: string;
}

export type ValidationResult<T> =
  | {
      ok: true;
      data: T;
    }
  | {
      ok: false;
      issues: ValidationIssueDetail[];
    };

/**
 * Converts a ZodError into a deterministic, framework-independent array of issue details.
 */
export function formatZodIssues(error: z.ZodError): ValidationIssueDetail[] {
  return error.issues.map((issue) => ({
    path: issue.path.length > 0 ? issue.path.map(String).join(".") : "$root",
    message: issue.message,
    code: issue.code,
  }));
}

/**
 * Validates unknown input against a Zod schema without throwing or importing infrastructure.
 */
export function validateWithSchema<TSchema extends z.ZodType>(
  schema: TSchema,
  input: unknown,
): ValidationResult<z.infer<TSchema>> {
  const parsed = schema.safeParse(input);
  if (parsed.success) {
    return {
      ok: true,
      data: parsed.data,
    };
  }

  return {
    ok: false,
    issues: formatZodIssues(parsed.error),
  };
}

/**
 * Validates canonical UUID strings.
 */
export const uuidSchema = z.uuid("Must be a valid UUID.");

/**
 * Creates a trimmed non-empty string schema bounded by `maxLength`.
 */
export function nonEmptyTrimmedString(maxLength = 500): z.ZodString {
  return z
    .string()
    .trim()
    .min(1, "Value must not be empty.")
    .max(maxLength, `Value must be at most ${maxLength} characters.`);
}

/**
 * Validates ISO-8601 date-time strings with explicit UTC (`Z`) or numeric offset.
 */
export const isoDateTimeSchema = z.iso.datetime({
  offset: true,
  message: "Must be a valid ISO-8601 date-time string with timezone offset.",
});

/**
 * Creates a bounded integer pagination limit schema with a safe default.
 */
export function paginationLimitSchema(defaultLimit = 20, maxLimit = 100) {
  return z.coerce
    .number()
    .int("Limit must be an integer.")
    .min(1, "Limit must be at least 1.")
    .max(maxLimit, `Limit must be at most ${maxLimit}.`)
    .default(defaultLimit);
}
