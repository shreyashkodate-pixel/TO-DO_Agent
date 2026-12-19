import {
  jsonSuccess,
  parseJsonRequestBody,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { asProjectId, asTaskId } from "@/domain/ids";
import { apiCreateTaskBodySchema, parseTaskListSearchParams } from "@/validation/api";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const url = new URL(request.url);
    const parsedQuery = parseTaskListSearchParams(url.searchParams);

    const page = await runtime.services.taskService.list(serviceContext, {
      ...parsedQuery,
      parentTaskId:
        parsedQuery.parentTaskId === undefined
          ? undefined
          : parsedQuery.parentTaskId === null
            ? null
            : asTaskId(parsedQuery.parentTaskId),
      projectId:
        parsedQuery.projectId === undefined
          ? undefined
          : parsedQuery.projectId === null
            ? null
            : asProjectId(parsedQuery.projectId),
      tagId: parsedQuery.tagId,
    });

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
    const rawBody = await parseJsonRequestBody(request);
    const parsed = apiCreateTaskBodySchema.parse(rawBody);

    const created = await runtime.services.taskService.create(serviceContext, {
      title: parsed.title,
      description: parsed.description,
      status: parsed.status,
      priority: parsed.priority,
      parentTaskId:
        parsed.parentTaskId === undefined
          ? undefined
          : parsed.parentTaskId === null
            ? null
            : asTaskId(parsed.parentTaskId),
      projectId:
        parsed.projectId === undefined
          ? undefined
          : parsed.projectId === null
            ? null
            : asProjectId(parsed.projectId),
      dueAt: parsed.dueAt,
      dueAtExpression: parsed.dueAtExpression,
      scheduledStartAt: parsed.scheduledStartAt,
      scheduledEndAt: parsed.scheduledEndAt,
    });

    return jsonSuccess(created, { statusCode: 201, requestId });
  });
}
