import {
  jsonSuccess,
  parseJsonRequestBody,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { createTagInputSchema } from "@/validation/organization";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const items = await runtime.services.tagService.listAll(serviceContext);
    return jsonSuccess(items, { statusCode: 200, requestId });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const rawBody = await parseJsonRequestBody(request);
    const parsed = createTagInputSchema.parse(rawBody);
    const created = await runtime.services.tagService.create(serviceContext, parsed);
    return jsonSuccess(created, { statusCode: 201, requestId });
  });
}
