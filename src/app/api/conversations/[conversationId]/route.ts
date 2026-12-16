import { jsonSuccess, parseStrictParams, withAuthenticatedApi } from "@/app/api/_lib/route-handler";
import { asConversationId } from "@/domain/ids";
import { conversationIdParamSchema, parseGetConversationSearchParams } from "@/validation/api";

export async function GET(
  request: Request,
  context: { params: Promise<{ conversationId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { conversationId } = await parseStrictParams(context.params, (raw) =>
      conversationIdParamSchema.parse(raw),
    );
    const url = new URL(request.url);
    const query = parseGetConversationSearchParams(url.searchParams);

    const result = await runtime.services.conversationService.getById(
      serviceContext,
      asConversationId(conversationId),
      query.limit !== undefined ? { messageLimit: query.limit } : undefined,
    );

    return jsonSuccess(result, { statusCode: 200, requestId });
  });
}
