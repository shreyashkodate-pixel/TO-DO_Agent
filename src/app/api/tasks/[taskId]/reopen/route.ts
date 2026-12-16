import {
  jsonSuccess,
  parseJsonRequestBody,
  parseStrictParams,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { asTaskId } from "@/domain/ids";
import { apiVersionActionBodySchema, taskIdParamSchema } from "@/validation/api";

export async function POST(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { taskId } = await parseStrictParams(context.params, (raw) =>
      taskIdParamSchema.parse(raw),
    );
    const rawBody = await parseJsonRequestBody(request, { allowEmptyBody: true });
    const parsed = apiVersionActionBodySchema.parse(rawBody);

    const reopened = await runtime.services.taskService.reopen(
      serviceContext,
      asTaskId(taskId),
      parsed.expectedVersion !== undefined
        ? { expectedVersion: parsed.expectedVersion }
        : undefined,
    );

    return jsonSuccess(reopened, { statusCode: 200, requestId });
  });
}
