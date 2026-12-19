import {
  jsonSuccess,
  parseJsonRequestBody,
  parseStrictParams,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { noteIdParamSchema, updateStickyNoteInputSchema } from "@/validation/organization";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ noteId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { noteId } = await parseStrictParams(context.params, (raw) =>
      noteIdParamSchema.parse(raw),
    );
    const rawBody = await parseJsonRequestBody(request);
    const parsed = updateStickyNoteInputSchema.parse(rawBody);
    const updated = await runtime.services.stickyNoteService.update(serviceContext, noteId, parsed);
    return jsonSuccess(updated, { statusCode: 200, requestId });
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ noteId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { noteId } = await parseStrictParams(context.params, (raw) =>
      noteIdParamSchema.parse(raw),
    );
    await runtime.services.stickyNoteService.delete(serviceContext, noteId);
    return jsonSuccess({ deleted: true, id: noteId }, { statusCode: 200, requestId });
  });
}
