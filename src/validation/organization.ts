import { z } from "zod";
import {
  MAX_LIST_ID_LENGTH,
  MAX_LIST_NAME_LENGTH,
  MAX_STICKY_NOTE_CONTENT_LENGTH,
  MAX_STICKY_NOTE_TITLE_LENGTH,
  MAX_TAG_NAME_LENGTH,
  PASTEL_COLOR_TOKENS,
} from "@/domain/organization";
import { nonEmptyTrimmedString } from "./common";
import { boundedEntityIdSchema } from "./task";

export const pastelColorSchema = z.enum(PASTEL_COLOR_TOKENS);

export const listIdParamSchema = z.strictObject({
  listId: nonEmptyTrimmedString(MAX_LIST_ID_LENGTH).regex(
    /^[A-Za-z0-9._:-]{1,128}$/,
    "List ID may only contain alphanumeric characters, dots, underscores, colons, and hyphens.",
  ),
});

export const tagIdParamSchema = z.strictObject({
  tagId: boundedEntityIdSchema,
});

export const noteIdParamSchema = z.strictObject({
  noteId: boundedEntityIdSchema,
});

export const createListInputSchema = z.strictObject({
  id: nonEmptyTrimmedString(MAX_LIST_ID_LENGTH)
    .regex(
      /^[A-Za-z0-9._:-]{1,128}$/,
      "List ID may only contain alphanumeric characters, dots, underscores, colons, and hyphens.",
    )
    .optional(),
  name: nonEmptyTrimmedString(MAX_LIST_NAME_LENGTH),
  color: pastelColorSchema.optional(),
  sortOrder: z.number().int().min(0).max(100000).optional(),
});

export const updateListInputSchema = z
  .strictObject({
    name: nonEmptyTrimmedString(MAX_LIST_NAME_LENGTH).optional(),
    color: pastelColorSchema.optional(),
    sortOrder: z.number().int().min(0).max(100000).optional(),
  })
  .superRefine((data, ctx) => {
    if (!Object.values(data).some((v) => v !== undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "Update payload must include at least one field.",
      });
    }
  });

export const createTagInputSchema = z.strictObject({
  name: nonEmptyTrimmedString(MAX_TAG_NAME_LENGTH),
  color: pastelColorSchema.optional(),
});

export const updateTagInputSchema = z
  .strictObject({
    name: nonEmptyTrimmedString(MAX_TAG_NAME_LENGTH).optional(),
    color: pastelColorSchema.optional(),
  })
  .superRefine((data, ctx) => {
    if (!Object.values(data).some((v) => v !== undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "Update payload must include at least one field.",
      });
    }
  });

export const attachTaskTagInputSchema = z.strictObject({
  tagId: boundedEntityIdSchema,
});

export const createStickyNoteInputSchema = z.strictObject({
  title: nonEmptyTrimmedString(MAX_STICKY_NOTE_TITLE_LENGTH),
  content: z.string().max(MAX_STICKY_NOTE_CONTENT_LENGTH).optional(),
  color: pastelColorSchema.optional(),
  sortOrder: z.number().int().min(0).max(100000).optional(),
});

export const updateStickyNoteInputSchema = z
  .strictObject({
    title: nonEmptyTrimmedString(MAX_STICKY_NOTE_TITLE_LENGTH).optional(),
    content: z.string().max(MAX_STICKY_NOTE_CONTENT_LENGTH).optional(),
    color: pastelColorSchema.optional(),
    sortOrder: z.number().int().min(0).max(100000).optional(),
  })
  .superRefine((data, ctx) => {
    if (!Object.values(data).some((v) => v !== undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [],
        message: "Update payload must include at least one field.",
      });
    }
  });
