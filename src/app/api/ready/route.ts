import { jsonSuccess, toHttpErrorResponse, withPublicApi } from "@/app/api/_lib/route-handler";
import { getApiRuntime } from "@/app/api/_lib/runtime";
import { ModelUnavailableError } from "@/infrastructure/errors";

export async function GET(request: Request): Promise<Response> {
  return withPublicApi(request, async ({ requestId }) => {
    try {
      const runtime = getApiRuntime();
      if (runtime.env.aiMode !== "mock") {
        throw new ModelUnavailableError("AI_MODE must remain 'mock' during Phase 1.");
      }

      // Probe deterministic mock model creation & in-memory runtime presence (zero DB/prod claims)
      const model = runtime.orchestratorRuntime.modelFactory.getModel("orchestrator");
      if (!model) {
        throw new ModelUnavailableError(
          "Mock model factory failed to produce an orchestrator model.",
        );
      }

      return jsonSuccess(
        {
          status: "ready",
          service: "to-do",
          mode: "phase-1",
          checks: {
            config: "ok",
            inMemoryRuntime: "ok",
            modelFactory: "mock_ready",
          },
        },
        { statusCode: 200, requestId },
      );
    } catch {
      return toHttpErrorResponse(
        new ModelUnavailableError("Phase 1 runtime is not ready.", {
          checks: {
            config: "unavailable",
          },
        }),
        requestId,
      );
    }
  });
}
