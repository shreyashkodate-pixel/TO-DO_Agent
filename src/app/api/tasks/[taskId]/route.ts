import {
  jsonSuccess,
  parseJsonRequestBody,
  parseStrictParams,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { asProjectId, asTaskId } from "@/domain/ids";
import {
  extractPatchAndVersion,
  parseGetTaskByIdSearchParams,
  taskIdParamSchema,
} from "@/validation/api";

export async function GET(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { taskId } = await parseStrictParams(context.params, (raw) =>
      taskIdParamSchema.parse(raw),
    );
    const url = new URL(request.url);
    const query = parseGetTaskByIdSearchParams(url.searchParams);

    const task = await runtime.services.taskService.getById(serviceContext, asTaskId(taskId), {
      includeDeleted: query.includeDeleted,
    });

    return jsonSuccess(task, { statusCode: 200, requestId });
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { taskId } = await parseStrictParams(context.params, (raw) =>
      taskIdParamSchema.parse(raw),
    );
    const rawBody = await parseJsonRequestBody(request);
    const { patch, options } = extractPatchAndVersion(rawBody);

    const updated = await runtime.services.taskService.update(
      serviceContext,
      asTaskId(taskId),
      {
        title: patch.title,
        description: patch.description,
        status: patch.status,
        priority: patch.priority,
        parentTaskId:
          patch.parentTaskId === undefined
            ? undefined
            : patch.parentTaskId === null
              ? null
              : asTaskId(patch.parentTaskId),
        projectId:
          patch.projectId === undefined
            ? undefined
            : patch.projectId === null
              ? null
              : asProjectId(patch.projectId),
        dueAt: patch.dueAt,
        dueAtExpression: patch.dueAtExpression,
        scheduledStartAt: patch.scheduledStartAt,
        scheduledEndAt: patch.scheduledEndAt,
      },
      options,
    );

    return jsonSuccess(updated, { statusCode: 200, requestId });
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ taskId: string }> },
): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const { taskId } = await parseStrictParams(context.params, (raw) =>
      taskIdParamSchema.parse(raw),
    );

    const softDeleted = await runtime.services.taskService.softDelete(
      serviceContext,
      asTaskId(taskId),
    );

    return jsonSuccess(softDeleted, { statusCode: 200, requestId });
  });
}
