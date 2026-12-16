import { jsonSuccess, withPublicApi } from "@/app/api/_lib/route-handler";

export async function GET(request: Request): Promise<Response> {
  return withPublicApi(request, async ({ requestId }) =>
    jsonSuccess(
      {
        status: "ok",
        service: "to-do",
        mode: "phase-1",
      },
      { statusCode: 200, requestId },
    ),
  );
}
