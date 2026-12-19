import { jsonSuccess, parseStrictParams, withAuthenticatedApi } from "@/app/api/_lib/route-handler";
import { asTaskId } from "@/domain/ids";
import { z } from "zod";
import { boundedEntityIdSchema } from "@/validation/task";

const taskTagParamsSchema = z.strictObject({
  taskId: boundedEntityIdSchema,
  tagId: boundedEntityIdSchema,
});

export async function DELETE(
  request: Request,
  context: { params: Promise<{ taskId: string; tagId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { taskId, tagId } = await parseStrictParams(context.params, (raw) =>
      taskTagParamsSchema.parse(raw),
    );
    await runtime.services.tagService.detachFromTask(serviceContext, asTaskId(taskId), tagId);
    return jsonSuccess({ removed: true, taskId, tagId }, { statusCode: 200, requestId });
  });
}
