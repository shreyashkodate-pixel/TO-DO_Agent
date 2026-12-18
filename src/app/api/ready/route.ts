import { jsonSuccess, toHttpErrorResponse, withPublicApi } from "@/app/api/_lib/route-handler";
import { getApiRuntime, type ApiRuntime } from "@/app/api/_lib/runtime";
import { ModelUnavailableError } from "@/infrastructure/errors";

export async function GET(request: Request): Promise<Response> {
  return withPublicApi(request, async ({ requestId }) => {
    let runtime: ApiRuntime | null = null;
    try {
      runtime = getApiRuntime();
      if (runtime.env.aiMode !== "mock" && runtime.env.aiMode !== "gemini") {
        throw new ModelUnavailableError("AI_MODE must be either 'mock' or 'gemini'.");
      }

      const model = runtime.orchestratorRuntime.modelFactory.getModel("orchestrator");
      if (!model) {
        throw new ModelUnavailableError(
          "Mock model factory failed to produce an orchestrator model.",
        );
      }

      const storageReady = await runtime.services.checkReadiness();

      return jsonSuccess(
        {
          status: "ready",
          service: "to-do",
          mode: storageReady.mode,
          checks: {
            config: "ok",
            ...storageReady.checks,
            modelFactory: runtime.env.aiMode === "gemini" ? "gemini_ready" : "mock_ready",
          },
        },
        { statusCode: 200, requestId },
      );
    } catch {
      const isPostgres = runtime?.env.storageMode === "postgres";
      return toHttpErrorResponse(
        new ModelUnavailableError(
          isPostgres ? "PostgreSQL runtime is not ready." : "Phase 1 runtime is not ready.",
          {
            checks: isPostgres
              ? {
                  config: "ok",
                  database: "unavailable",
                }
              : {
                  config: "unavailable",
                },
          },
        ),
        requestId,
      );
    }
  });
}
