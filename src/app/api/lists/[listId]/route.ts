import {
  jsonSuccess,
  parseJsonRequestBody,
  parseStrictParams,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { listIdParamSchema, updateListInputSchema } from "@/validation/organization";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ listId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { listId } = await parseStrictParams(context.params, (raw) =>
      listIdParamSchema.parse(raw),
    );
    const rawBody = await parseJsonRequestBody(request);
    const parsed = updateListInputSchema.parse(rawBody);
    const updated = await runtime.services.listService.update(serviceContext, listId, parsed);
    return jsonSuccess(updated, { statusCode: 200, requestId });
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ listId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { listId } = await parseStrictParams(context.params, (raw) =>
      listIdParamSchema.parse(raw),
    );
    await runtime.services.listService.delete(serviceContext, listId);
    return jsonSuccess({ deleted: true, id: listId }, { statusCode: 200, requestId });
  });
}
