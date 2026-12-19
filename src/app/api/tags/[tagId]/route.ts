import {
  jsonSuccess,
  parseJsonRequestBody,
  parseStrictParams,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { tagIdParamSchema, updateTagInputSchema } from "@/validation/organization";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ tagId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { tagId } = await parseStrictParams(context.params, (raw) => tagIdParamSchema.parse(raw));
    const rawBody = await parseJsonRequestBody(request);
    const parsed = updateTagInputSchema.parse(rawBody);
    const updated = await runtime.services.tagService.update(serviceContext, tagId, parsed);
    return jsonSuccess(updated, { statusCode: 200, requestId });
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ tagId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { tagId } = await parseStrictParams(context.params, (raw) => tagIdParamSchema.parse(raw));
    await runtime.services.tagService.delete(serviceContext, tagId);
    return jsonSuccess({ deleted: true, id: tagId }, { statusCode: 200, requestId });
  });
}
