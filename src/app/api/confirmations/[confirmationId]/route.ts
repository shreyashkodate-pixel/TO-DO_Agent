import { jsonSuccess, parseStrictParams, withAuthenticatedApi } from "@/app/api/_lib/route-handler";
import { asPendingActionId } from "@/domain/ids";
import { confirmationIdParamSchema } from "@/validation/api";

export async function GET(
  request: Request,
  context: { params: Promise<{ confirmationId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { confirmationId } = await parseStrictParams(context.params, (raw) =>
      confirmationIdParamSchema.parse(raw),
    );

    const action = await runtime.services.confirmationService.getById(
      serviceContext,
      asPendingActionId(confirmationId),
    );

    return jsonSuccess(action, { statusCode: 200, requestId });
  });
}
