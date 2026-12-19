import {
  jsonSuccess,
  parseJsonRequestBody,
  withAuthenticatedApi,
} from "@/app/api/_lib/route-handler";
import { createStickyNoteInputSchema } from "@/validation/organization";

export async function GET(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const items = await runtime.services.stickyNoteService.listAll(serviceContext);
    return jsonSuccess(items, { statusCode: 200, requestId });
  });
}

export async function POST(request: Request): Promise<Response> {
  return withAuthenticatedApi(request, async ({ runtime, serviceContext, requestId }) => {
    const rawBody = await parseJsonRequestBody(request);
    const parsed = createStickyNoteInputSchema.parse(rawBody);
    const created = await runtime.services.stickyNoteService.create(serviceContext, parsed);
    return jsonSuccess(created, { statusCode: 201, requestId });
  });
}
