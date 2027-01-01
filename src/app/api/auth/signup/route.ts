import { buildSessionCookieHeader } from "@/infrastructure/auth-crypto";
import { validateRequestOrigin } from "@/infrastructure/origin-guard";
import { jsonSuccess, parseJsonRequestBody, withPublicApi } from "@/app/api/_lib/route-handler";
import { getApiRuntime } from "@/app/api/_lib/runtime";

export async function POST(request: Request): Promise<Response> {
  return withPublicApi(request, async () => {
    validateRequestOrigin(request);
    const body = await parseJsonRequestBody(request);
    const runtime = getApiRuntime();
    const session = await runtime.services.authService.signup(body);

    const cookieHeader = buildSessionCookieHeader({
      cookieName: runtime.env.authCookieName,
      token: session.token,
      maxAgeSeconds: session.maxAgeSeconds,
      secure: runtime.env.effectiveEnv === "production" || runtime.env.effectiveEnv === "staging",
    });

    return jsonSuccess(
      {
        user: session.user,
        expiresAt: session.expiresAt,
      },
      {
        statusCode: 201,
        headers: {
          "Set-Cookie": cookieHeader,
          "Cache-Control": "no-store",
        },
      },
    );
  });
}
