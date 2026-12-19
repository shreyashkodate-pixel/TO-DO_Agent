import {
  jsonSuccess,
  parseJsonRequestBody,
  parseStrictParams,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { asTaskId } from "@/domain/ids";
import { taskIdParamSchema } from "@/validation/api";
import { attachTaskTagInputSchema } from "@/validation/organization";

export async function GET(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { taskId } = await parseStrictParams(context.params, (raw) =>
      taskIdParamSchema.parse(raw),
    );
    const items = await runtime.services.tagService.listByTaskId(serviceContext, asTaskId(taskId));
    return jsonSuccess(items, { statusCode: 200, requestId });
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { taskId } = await parseStrictParams(context.params, (raw) =>
      taskIdParamSchema.parse(raw),
    );
    const rawBody = await parseJsonRequestBody(request);
    const parsed = attachTaskTagInputSchema.parse(rawBody);
    const items = await runtime.services.tagService.attachToTask(
      serviceContext,
      asTaskId(taskId),
      parsed.tagId,
    );
    return jsonSuccess(items, { statusCode: 200, requestId });
  });
}
