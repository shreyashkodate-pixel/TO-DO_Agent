import { readCookieFromHeader } from "@/infrastructure/auth-crypto";
import { jsonSuccess, withPublicApi } from "@/app/api/_lib/route-handler";
import { getApiRuntime } from "@/app/api/_lib/runtime";

export async function GET(request: Request): Promise<Response> {
  return withPublicApi(request, async () => {
    const runtime = getApiRuntime();
    const token = readCookieFromHeader(
      request.headers.get("cookie") ?? undefined,
      runtime.env.authCookieName,
    );
    const user = await runtime.services.authService.resolveUserBySessionToken(token);

    return jsonSuccess(
      {
        authenticated: user !== null,
        user,
        identityMode: runtime.env.identityMode,
      },
      {
        statusCode: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  });
}
