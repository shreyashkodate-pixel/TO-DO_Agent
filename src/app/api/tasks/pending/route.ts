import { jsonSuccess, withAuthenticatedApi } from "@/app/api/_lib/route-handler";
import { asTaskId } from "@/domain/ids";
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
