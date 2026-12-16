import {
  jsonSuccess,
  parseJsonRequestBody,
  parseStrictParams,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { asTaskId } from "@/domain/ids";
import { apiEmptyActionBodySchema, taskIdParamSchema } from "@/validation/api";

export async function POST(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { taskId } = await parseStrictParams(context.params, (raw) =>
      taskIdParamSchema.parse(raw),
    );
    const rawBody = await parseJsonRequestBody(request, { allowEmptyBody: true });
    apiEmptyActionBodySchema.parse(rawBody);

    const restored = await runtime.services.taskService.restore(serviceContext, asTaskId(taskId));

    return jsonSuccess(restored, { statusCode: 200, requestId });
  });
}
