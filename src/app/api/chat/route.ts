import { createUIMessageStreamResponse } from "ai";
import {
  CONVERSATION_ID_HEADER,
  parseJsonRequestBody,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { asConversationId, type ConversationId } from "@/domain/ids";
import { REQUEST_ID_HEADER } from "@/infrastructure/request-context";
import { apiChatRequestBodySchema } from "@/validation/api";

export async function POST(request: Request): Promise<Response> {
  return withAuthenticatedApi(
    request,
    async ({ runtime, trustedContext, serviceContext, requestId }) => {
      const rawBody = await parseJsonRequestBody(request);
      const parsed = apiChatRequestBodySchema.parse(rawBody);

      let resolvedConversationId: ConversationId;
      if (parsed.conversationId === undefined || parsed.conversationId === null) {
        // OD-017-02: Omitted or null conversationId auto-creates an owner-scoped conversation
        const created = await runtime.services.conversationService.createConversation(
          serviceContext,
          {},
        );
        resolvedConversationId = created.id;
      } else {
        // Preflight ownership BEFORE opening SSE stream so missing/foreign IDs return 404 JSON
        resolvedConversationId = asConversationId(parsed.conversationId);
        await runtime.services.conversationService.getById(serviceContext, resolvedConversationId, {
          messageLimit: 1,
        });
      }

      const { stream, outcome } = runtime.orchestratorRuntime.orchestrator.stream({
        trustedContext,
        request: {
          conversationId: resolvedConversationId,
          message: parsed.message,
          clientRequestId: parsed.clientRequestId ?? null,
        },
        abortSignal: request.signal,
      });

      // Prevent unhandled rejection if caller disconnects or pre-stream initialization rejects
      outcome.catch(() => {});

      return createUIMessageStreamResponse({
        stream,
        status: 200,
        headers: {
          [REQUEST_ID_HEADER]: requestId,
          [CONVERSATION_ID_HEADER]: resolvedConversationId,
        },
      });
    },
  );
}
