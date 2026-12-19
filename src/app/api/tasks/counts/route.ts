import { jsonSuccess, withAuthenticatedApi } from "@/app/api/_lib/route-handler";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const counts = await runtime.services.taskService.countSummary(serviceContext);
    return jsonSuccess(counts, { statusCode: 200, requestId });
  });
}
