import { z } from "zod";
import {
  MAX_TASK_DESCRIPTION_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  TASK_PRIORITIES,
  TASK_SORT_FIELDS,
  TASK_STATUSES,
  TASK_VIEW_FILTERS,
} from "@/domain/task";
import { isoDateTimeSchema, nonEmptyTrimmedString } from "./common";

const NO_CONTROL_CHARS_PATTERN = /^[^\u0000-\u001F\u007F]+$/;

export const boundedEntityIdSchema = nonEmptyTrimmedString(128).regex(
  NO_CONTROL_CHARS_PATTERN,
  "Identifier contains invalid control characters.",
);

export const createTaskInputSchema = z
  .strictObject({
    title: nonEmptyTrimmedString(MAX_TASK_TITLE_LENGTH),
    description: z.string().max(MAX_TASK_DESCRIPTION_LENGTH).nullable().optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    parentTaskId: boundedEntityIdSchema.nullable().optional(),
    projectId: boundedEntityIdSchema.nullable().optional(),
    dueAt: isoDateTimeSchema.nullable().optional(),
    dueAtExpression: nonEmptyTrimmedString(128).nullable().optional(),
    scheduledStartAt: isoDateTimeSchema.nullable().optional(),
    scheduledEndAt: isoDateTimeSchema.nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.dueAt !== undefined &&
      data.dueAt !== null &&
      data.dueAtExpression !== undefined &&
      data.dueAtExpression !== null
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["dueAtExpression"],
        message: "dueAt and dueAtExpression cannot both be provided simultaneously.",
      });
    }
    if (
      data.scheduledStartAt !== undefined &&
      data.scheduledStartAt !== null &&
      data.scheduledEndAt !== undefined &&
      data.scheduledEndAt !== null &&
      Date.parse(data.scheduledStartAt) > Date.parse(data.scheduledEndAt)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["scheduledStartAt"],
        message: "scheduledStartAt must be less than or equal to scheduledEndAt.",
      });
    }
  });

export const updateTaskInputSchema = z
  .strictObject({
    title: nonEmptyTrimmedString(MAX_TASK_TITLE_LENGTH).optional(),
    description: z.string().max(MAX_TASK_DESCRIPTION_LENGTH).nullable().optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    parentTaskId: boundedEntityIdSchema.nullable().optional(),
    projectId: boundedEntityIdSchema.nullable().optional(),
    dueAt: isoDateTimeSchema.nullable().optional(),
    dueAtExpression: nonEmptyTrimmedString(128).nullable().optional(),
    scheduledStartAt: isoDateTimeSchema.nullable().optional(),
    scheduledEndAt: isoDateTimeSchema.nullable().optional(),
  })
  .superRefine((data, ctx) => {
    const hasDefinedField = Object.values(data).some((v) => v !== undefined);
    if (!hasDefinedField) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "Update patch must include at least one field to update.",
      });
    }
    if (
      data.dueAt !== undefined &&
      data.dueAt !== null &&
      data.dueAtExpression !== undefined &&
      data.dueAtExpression !== null
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["dueAtExpression"],
        message: "dueAt and dueAtExpression cannot both be provided simultaneously.",
      });
    }
    if (
      data.scheduledStartAt !== undefined &&
      data.scheduledStartAt !== null &&
      data.scheduledEndAt !== undefined &&
      data.scheduledEndAt !== null &&
      Date.parse(data.scheduledStartAt) > Date.parse(data.scheduledEndAt)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["scheduledStartAt"],
        message: "scheduledStartAt must be less than or equal to scheduledEndAt.",
      });
    }
  });

export const taskListQuerySchema = z.strictObject({
  view: z.enum(TASK_VIEW_FILTERS).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  excludeCompleted: z.boolean().optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  search: z.string().max(200).optional(),
  dueBefore: isoDateTimeSchema.optional(),
  dueAfter: isoDateTimeSchema.optional(),
  parentTaskId: boundedEntityIdSchema.nullable().optional(),
  projectId: boundedEntityIdSchema.nullable().optional(),
  tagId: boundedEntityIdSchema.optional(),
  sortBy: z.enum(TASK_SORT_FIELDS).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  cursor: nonEmptyTrimmedString(512).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

export const getPendingTasksQuerySchema = z.strictObject({
  priority: z.enum(TASK_PRIORITIES).optional(),
  search: z.string().max(200).optional(),
  dueBefore: isoDateTimeSchema.optional(),
  dueAfter: isoDateTimeSchema.optional(),
  parentTaskId: boundedEntityIdSchema.nullable().optional(),
  projectId: boundedEntityIdSchema.nullable().optional(),
  tagId: boundedEntityIdSchema.optional(),
  sortBy: z.enum(TASK_SORT_FIELDS).optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  cursor: nonEmptyTrimmedString(512).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

export const expectedVersionOptionSchema = z.strictObject({
  expectedVersion: z.number().int().min(1).optional(),
});
