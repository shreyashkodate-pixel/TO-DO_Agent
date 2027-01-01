import { buildClearSessionCookieHeader, readCookieFromHeader } from "@/infrastructure/auth-crypto";
import { validateRequestOrigin } from "@/infrastructure/origin-guard";
import { jsonSuccess, withPublicApi } from "@/app/api/_lib/route-handler";
import { getApiRuntime } from "@/app/api/_lib/runtime";

export async function POST(request: Request): Promise<Response> {
  return withPublicApi(request, async () => {
    validateRequestOrigin(request);
    const runtime = getApiRuntime();
    const token = readCookieFromHeader(
      request.headers.get("cookie") ?? undefined,
      runtime.env.authCookieName,
    );
    await runtime.services.authService.logoutBySessionToken(token);

    const clearCookieHeader = buildClearSessionCookieHeader({
      cookieName: runtime.env.authCookieName,
      secure: runtime.env.effectiveEnv === "production" || runtime.env.effectiveEnv === "staging",
    });

    return jsonSuccess(
      { loggedOut: true },
      {
        statusCode: 200,
        headers: {
          "Set-Cookie": clearCookieHeader,
          "Cache-Control": "no-store",
        },
      },
    );
  });
}
