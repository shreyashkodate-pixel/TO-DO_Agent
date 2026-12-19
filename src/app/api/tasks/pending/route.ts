import { jsonSuccess, withAuthenticatedApi } from "@/app/api/_lib/route-handler";
import { asProjectId, asTaskId } from "@/domain/ids";
import { parsePendingTasksSearchParams } from "@/validation/api";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const url = new URL(request.url);
    const parsedQuery = parsePendingTasksSearchParams(url.searchParams);

    const page = await runtime.services.taskService.getPending(serviceContext, {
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
