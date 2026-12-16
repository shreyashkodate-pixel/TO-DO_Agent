import {
  jsonSuccess,
  parseJsonRequestBody,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import {
  apiCreateConversationBodySchema,
  parseConversationListSearchParams,
} from "@/validation/api";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const url = new URL(request.url);
    const parsedQuery = parseConversationListSearchParams(url.searchParams);

    const page = await runtime.services.conversationService.listConversations(
      serviceContext,
      parsedQuery,
    );

    return jsonSuccess(page.items, {
      statusCode: 200,
      requestId,
      meta: {
        pagination: {
          nextCursor: page.nextCursor,
          totalCount: page.totalCount,
          limit: parsedQuery.limit ?? 20,
        },
      },
    });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const rawBody = await parseJsonRequestBody(request, { allowEmptyBody: true });
    const parsed = apiCreateConversationBodySchema.parse(rawBody);

    const created = await runtime.services.conversationService.createConversation(
      serviceContext,
      parsed,
    );

    return jsonSuccess(created, { statusCode: 201, requestId });
  });
}
