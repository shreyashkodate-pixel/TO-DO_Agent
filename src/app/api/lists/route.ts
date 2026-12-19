import {
  jsonSuccess,
  parseJsonRequestBody,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { createListInputSchema } from "@/validation/organization";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const items = await runtime.services.listService.listAll(serviceContext);
    return jsonSuccess(items, { statusCode: 200, requestId });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const rawBody = await parseJsonRequestBody(request);
    const parsed = createListInputSchema.parse(rawBody);
    const created = await runtime.services.listService.create(serviceContext, parsed);
    return jsonSuccess(created, { statusCode: 201, requestId });
  });
}
