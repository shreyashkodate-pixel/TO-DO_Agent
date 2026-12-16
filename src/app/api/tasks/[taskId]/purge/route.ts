import {
  jsonSuccess,
  parseJsonRequestBody,
  parseStrictParams,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { asConversationId, asTaskId } from "@/domain/ids";
import { apiPurgeTaskBodySchema, taskIdParamSchema } from "@/validation/api";

export async function POST(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { taskId } = await parseStrictParams(context.params, (raw) =>
      taskIdParamSchema.parse(raw),
    );
    const rawBody = await parseJsonRequestBody(request, { allowEmptyBody: true });
    const parsed = apiPurgeTaskBodySchema.parse(rawBody);

    const pendingAction = await runtime.services.confirmationService.createPendingAction(
      serviceContext,
      {
        actionType: "TASK_PURGE",
        resourceId: asTaskId(taskId),
        conversationId:
          parsed.conversationId === undefined
            ? undefined
            : parsed.conversationId === null
              ? null
              : asConversationId(parsed.conversationId),
        payload: parsed.reason !== undefined ? { reason: parsed.reason } : undefined,
      },
    );

    return jsonSuccess(
      {
        status: "confirmation_required",
        confirmationId: pendingAction.id,
        action: pendingAction,
      },
      { statusCode: 202, requestId },
    );
  });
}
