import { z } from "zod";
import { PENDING_ACTION_TYPES } from "@/domain/pending-action";
import { nonEmptyTrimmedString } from "./common";
import { boundedEntityIdSchema } from "./task";

export const createConfirmationInputSchema = z.strictObject({
  actionType: z.enum(PENDING_ACTION_TYPES),
  resourceId: boundedEntityIdSchema,
  conversationId: boundedEntityIdSchema.nullable().optional(),
  summary: nonEmptyTrimmedString(500).optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  expiryMinutes: z.number().finite().gt(0).max(1440).optional(),
});
