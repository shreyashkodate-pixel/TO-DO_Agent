import {
  jsonSuccess,
  parseJsonRequestBody,
  parseStrictParams,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { asPendingActionId } from "@/domain/ids";
import { apiEmptyActionBodySchema, confirmationIdParamSchema } from "@/validation/api";

export async function POST(
  request: Request,
  context: { params: Promise<{ confirmationId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { confirmationId } = await parseStrictParams(context.params, (raw) =>
      confirmationIdParamSchema.parse(raw),
    );
    const rawBody = await parseJsonRequestBody(request, { allowEmptyBody: true });
    apiEmptyActionBodySchema.parse(rawBody);

    const result = await runtime.services.confirmationService.confirm(
      serviceContext,
      asPendingActionId(confirmationId),
    );

    return jsonSuccess(result, { statusCode: 200, requestId });
  });
}
