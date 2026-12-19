import { z } from "zod";
import { DEFAULT_CONVERSATION_MAX_MESSAGES } from "@/domain/conversation";
import { TASK_PRIORITIES, TASK_SORT_FIELDS, TASK_STATUSES, TASK_VIEW_FILTERS } from "@/domain/task";
import { nonEmptyTrimmedString } from "./common";
import { conversationListQuerySchema, createConversationInputSchema } from "./conversation";
import {
  boundedEntityIdSchema,
  createTaskInputSchema,
  expectedVersionOptionSchema,
  getPendingTasksQuerySchema,
  taskListQuerySchema,
  updateTaskInputSchema,
} from "./task";

export const MAX_HTTP_JSON_BODY_BYTES = 64 * 1024;

export const taskIdParamSchema = z.strictObject({
  taskId: boundedEntityIdSchema,
});

export const conversationIdParamSchema = z.strictObject({
  conversationId: boundedEntityIdSchema,
});

export const confirmationIdParamSchema = z.strictObject({
  confirmationId: boundedEntityIdSchema,
});

const strictQueryBooleanSchema = z.preprocess(
  (raw) => {
    if (raw === "true") {
      return true;
    }
    if (raw === "false") {
      return false;
    }
    return raw;
  },
  z.boolean({ error: "Query boolean parameter must be 'true' or 'false'." }),
);

function strictQueryIntSchema(min: number, max: number) {
  return z.preprocess(
    (raw) => {
      if (typeof raw === "string") {
        const trimmed = raw.trim();
        if (/^\d+$/.test(trimmed)) {
          return Number(trimmed);
        }
        return Number.NaN;
      }
      return raw;
    },
    z
      .number()
      .int("Query limit must be an integer.")
      .min(min, `Query limit must be at least ${min}.`)
      .max(max, `Query limit must be at most ${max}.`),
  );
}

const strictNullableParentTaskIdQuerySchema = z.preprocess((raw) => {
  if (raw === "null") {
    return null;
  }
  return raw;
}, boundedEntityIdSchema.nullable());

const strictNullableProjectIdQuerySchema = z.preprocess((raw) => {
  if (raw === "null") {
    return null;
  }
  return raw;
}, boundedEntityIdSchema.nullable());

function urlSearchParamsToRecord(searchParams: URLSearchParams): Record<string, string | string[]> {
  const entries = new Map<string, string | string[]>();

  for (const [key, value] of searchParams.entries()) {
    const existing = entries.get(key);
    if (existing === undefined) {
      entries.set(key, value);
    } else if (Array.isArray(existing)) {
      entries.set(key, [...existing, value]);
    } else {
      entries.set(key, [existing, value]);
    }
  }

  return Object.fromEntries(entries);
}

const rawTaskListQueryHttpSchema = z.strictObject({
  view: z.enum(TASK_VIEW_FILTERS).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  excludeCompleted: strictQueryBooleanSchema.optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  search: z.string().max(200).optional(),
  dueBefore: z.string().optional(),
  dueAfter: z.string().optional(),
  parentTaskId: strictNullableParentTaskIdQuerySchema.optional(),
  projectId: strictNullableProjectIdQuerySchema.optional(),
  tagId: boundedEntityIdSchema.optional(),
  sortBy: z.enum(TASK_SORT_FIELDS).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  cursor: nonEmptyTrimmedString(512).optional(),
  limit: strictQueryIntSchema(1, 100).optional(),
});

const rawPendingTasksQueryHttpSchema = z.strictObject({
  priority: z.enum(TASK_PRIORITIES).optional(),
  search: z.string().max(200).optional(),
  dueBefore: z.string().optional(),
  dueAfter: z.string().optional(),
  parentTaskId: strictNullableParentTaskIdQuerySchema.optional(),
  projectId: strictNullableProjectIdQuerySchema.optional(),
  tagId: boundedEntityIdSchema.optional(),
  sortBy: z.enum(TASK_SORT_FIELDS).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  cursor: nonEmptyTrimmedString(512).optional(),
  limit: strictQueryIntSchema(1, 100).optional(),
});

export const apiGetTaskByIdQuerySchema = z.strictObject({
  includeDeleted: strictQueryBooleanSchema.optional(),
});

const rawConversationListQueryHttpSchema = z.strictObject({
  cursor: nonEmptyTrimmedString(512).optional(),
  limit: strictQueryIntSchema(1, 100).optional(),
});

export const apiGetConversationQuerySchema = z.strictObject({
  limit: strictQueryIntSchema(1, DEFAULT_CONVERSATION_MAX_MESSAGES).optional(),
});

export function parseTaskListSearchParams(searchParams: URLSearchParams) {
  const coerced = rawTaskListQueryHttpSchema.parse(urlSearchParamsToRecord(searchParams));
  return taskListQuerySchema.parse(coerced);
}

export function parsePendingTasksSearchParams(searchParams: URLSearchParams) {
  const coerced = rawPendingTasksQueryHttpSchema.parse(urlSearchParamsToRecord(searchParams));
  return getPendingTasksQuerySchema.parse(coerced);
}

export function parseGetTaskByIdSearchParams(searchParams: URLSearchParams) {
  return apiGetTaskByIdQuerySchema.parse(urlSearchParamsToRecord(searchParams));
}

export function parseConversationListSearchParams(searchParams: URLSearchParams) {
  const coerced = rawConversationListQueryHttpSchema.parse(urlSearchParamsToRecord(searchParams));
  return conversationListQuerySchema.parse(coerced);
}

export function parseGetConversationSearchParams(searchParams: URLSearchParams) {
  return apiGetConversationQuerySchema.parse(urlSearchParamsToRecord(searchParams));
}

export const apiCreateTaskBodySchema = createTaskInputSchema;

/**
 * Sparse PATCH body schema (OD-017-03 & OD-017-04):
 * accepts optional canonical `expectedVersion` alongside updatable fields, rejects `{}` or
 * `{ expectedVersion }` with no update fields, and strips `expectedVersion` before passing to TaskService.
 */
export const apiPatchTaskBodySchema = z.strictObject({
  ...updateTaskInputSchema.shape,
  expectedVersion: z.number().int().min(1).optional(),
});

export function extractPatchAndVersion(rawBody: unknown): {
  readonly patch: z.infer<typeof updateTaskInputSchema>;
  readonly options?: { readonly expectedVersion: number };
} {
  const parsedEnvelope = apiPatchTaskBodySchema.parse(rawBody);
  const { expectedVersion, ...patchCandidate } = parsedEnvelope;
  const patch = updateTaskInputSchema.parse(patchCandidate);

  return {
    patch,
    options: expectedVersion !== undefined ? { expectedVersion } : undefined,
  };
}

export const apiVersionActionBodySchema = expectedVersionOptionSchema;

export const apiEmptyActionBodySchema = z.strictObject({});

export const apiPurgeTaskBodySchema = z.strictObject({
  reason: nonEmptyTrimmedString(200).optional(),
  conversationId: boundedEntityIdSchema.nullable().optional(),
});

export const apiCreateConversationBodySchema = createConversationInputSchema;

/**
 * HTTP `/api/chat` request schema (OD-017-02):
 * omitted or `null` `conversationId` auto-creates an owner-scoped conversation.
 * Strictly forbids client-supplied `userId` or `ownerId`.
 */
export const apiChatRequestBodySchema = z.strictObject({
  conversationId: boundedEntityIdSchema.nullable().optional(),
  message: nonEmptyTrimmedString(4000),
  clientRequestId: nonEmptyTrimmedString(128).nullable().optional(),
});

export type ApiCreateTaskBody = z.infer<typeof apiCreateTaskBodySchema>;
export type ApiPatchTaskBody = z.infer<typeof apiPatchTaskBodySchema>;
export type ApiPurgeTaskBody = z.infer<typeof apiPurgeTaskBodySchema>;
export type ApiChatRequestBody = z.infer<typeof apiChatRequestBodySchema>;
