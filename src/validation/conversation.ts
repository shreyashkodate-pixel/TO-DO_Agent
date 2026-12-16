import { z } from "zod";
import { MAX_CONVERSATION_TITLE_LENGTH, MESSAGE_ROLES } from "@/domain/conversation";
import { nonEmptyTrimmedString } from "./common";
import { boundedEntityIdSchema } from "./task";

export const textMessagePartSchema = z.strictObject({
  type: z.literal("text"),
  text: z.string(),
});

export const toolCallMessagePartSchema = z.strictObject({
  type: z.literal("tool-call"),
  toolCallId: nonEmptyTrimmedString(128),
  toolName: nonEmptyTrimmedString(128),
  args: z.record(z.string(), z.unknown()),
});

export const toolResultMessagePartSchema = z.strictObject({
  type: z.literal("tool-result"),
  toolCallId: nonEmptyTrimmedString(128),
  toolName: nonEmptyTrimmedString(128),
  ok: z.boolean(),
  result: z.unknown(),
});

export const agentEventMessagePartSchema = z.strictObject({
  type: z.literal("agent-event"),
  eventType: nonEmptyTrimmedString(128),
  agentId: nonEmptyTrimmedString(128),
  summary: z.string().max(1000).optional(),
});

export const messagePartSchema = z.discriminatedUnion("type", [
  textMessagePartSchema,
  toolCallMessagePartSchema,
  toolResultMessagePartSchema,
  agentEventMessagePartSchema,
]);

export const createConversationInputSchema = z.strictObject({
  title: z.string().max(MAX_CONVERSATION_TITLE_LENGTH).nullable().optional(),
});

export const portMessageInputSchema = z.strictObject({
  role: z.enum(MESSAGE_ROLES),
  parts: z.array(messagePartSchema).min(1, "Message parts must be non-empty."),
  partsSchemaVersion: z.number().int().min(1).optional(),
  clientRequestId: nonEmptyTrimmedString(128).nullable().optional(),
});

export const appendMessageInputSchema = z.strictObject({
  conversationId: boundedEntityIdSchema,
  role: z.enum(MESSAGE_ROLES),
  parts: z.array(messagePartSchema).min(1, "Message parts must be non-empty."),
  partsSchemaVersion: z.number().int().min(1).optional(),
  clientRequestId: nonEmptyTrimmedString(128).nullable().optional(),
});

export const conversationListQuerySchema = z.strictObject({
  cursor: nonEmptyTrimmedString(512).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});
