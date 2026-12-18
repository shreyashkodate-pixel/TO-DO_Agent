import {
  parseJsonEventStream,
  readUIMessageStream,
  uiMessageChunkSchema,
  type UIMessage,
} from "ai";
import {
  ApiClientError,
  resolveClientTimezone,
  resolveLocalDevSyntheticHeaders,
} from "@/lib/frontend/api-client";
import type {
  AgentActivityEventDataDto,
  ApiErrorEnvelope,
  PendingActionDto,
  ToolLifecycleEventDataDto,
} from "@/lib/frontend/types";

export type StreamExecutionPhase =
  | "idle"
  | "thinking"
  | "executing"
  | "awaiting_confirmation"
  | "completed"
  | "partially_completed"
  | "failed";

export interface StreamedChatSnapshot {
  readonly conversationId: string | null;
  readonly runId: string | null;
  readonly phase: StreamExecutionPhase;
  readonly text: string;
  readonly activities: readonly AgentActivityEventDataDto[];
  readonly tools: readonly ToolLifecycleEventDataDto[];
  readonly confirmations: readonly PendingActionDto[];
  readonly error: ApiClientError | null;
  readonly aborted: boolean;
}

export interface StreamChatOptions {
  readonly conversationId?: string | null;
  readonly message: string;
  readonly clientRequestId?: string | null;
  readonly signal?: AbortSignal;
  readonly onConversationId?: (conversationId: string) => void;
  readonly onUpdate?: (snapshot: StreamedChatSnapshot) => void;
}

function extractConfirmationActions(uiMessage: UIMessage): readonly PendingActionDto[] {
  const actions: PendingActionDto[] = [];
  const seenIds = new Set<string>();

  for (const part of uiMessage.parts) {
    const candidate = part as {
      readonly type?: string;
      readonly output?: unknown;
    };
    if (!candidate.output || typeof candidate.output !== "object") {
      continue;
    }
    const output = candidate.output as {
      readonly ok?: boolean;
      readonly data?: {
        readonly status?: string;
        readonly confirmationId?: string;
        readonly action?: PendingActionDto;
      };
    };
    if (
      output.ok === true &&
      output.data?.status === "confirmation_required" &&
      output.data.action &&
      !seenIds.has(output.data.action.id)
    ) {
      seenIds.add(output.data.action.id);
      actions.push(output.data.action);
    }
  }

  return actions;
}

function extractTextFromUIMessage(uiMessage: UIMessage): string {
  const chunks: string[] = [];
  for (const part of uiMessage.parts) {
    if (part.type === "text" && typeof part.text === "string") {
      chunks.push(part.text);
    }
  }
  return chunks.join("");
}

function extractAgentActivities(uiMessage: UIMessage): readonly AgentActivityEventDataDto[] {
  const items: AgentActivityEventDataDto[] = [];
  for (const part of uiMessage.parts) {
    if (part.type === "data-agent-activity" && "data" in part && part.data) {
      items.push(part.data as AgentActivityEventDataDto);
    }
  }
  return items;
}

function extractToolLifecycles(uiMessage: UIMessage): readonly ToolLifecycleEventDataDto[] {
  const items: ToolLifecycleEventDataDto[] = [];
  for (const part of uiMessage.parts) {
    if (part.type === "data-tool-lifecycle" && "data" in part && part.data) {
      items.push(part.data as ToolLifecycleEventDataDto);
    }
  }
  return items;
}

function derivePhase(params: {
  readonly activities: readonly AgentActivityEventDataDto[];
  readonly tools: readonly ToolLifecycleEventDataDto[];
  readonly confirmations: readonly PendingActionDto[];
  readonly text: string;
  readonly isDone: boolean;
  readonly aborted: boolean;
  readonly hasError: boolean;
}): StreamExecutionPhase {
  if (params.hasError || params.aborted) {
    return params.text.trim().length > 0 ? "partially_completed" : "failed";
  }

  const hasToolFailure = params.tools.some((t) => t.eventType === "tool.failed" || t.ok === false);
  const pendingConf = params.confirmations.some((c) => c.status === "PENDING");

  if (!params.isDone) {
    if (pendingConf) {
      return "awaiting_confirmation";
    }
    const startedCount = params.tools.filter((t) => t.eventType === "tool.started").length;
    const finishedCount = params.tools.filter(
      (t) => t.eventType === "tool.completed" || t.eventType === "tool.failed",
    ).length;
    if (startedCount > finishedCount) {
      return "executing";
    }
    return "thinking";
  }

  if (pendingConf) {
    return "awaiting_confirmation";
  }
  if (hasToolFailure) {
    return "partially_completed";
  }
  return "completed";
}

/**
 * Direct typed SSE client over `POST /api/chat` using `ai@7.1.5` (`parseJsonEventStream` +
 * `readUIMessageStream`), complying with EXEC-01 without `@ai-sdk/react`.
 */
export async function streamChatTurn(options: StreamChatOptions): Promise<StreamedChatSnapshot> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-timezone": resolveClientTimezone(),
    ...resolveLocalDevSyntheticHeaders(),
  };

  let response: Response;
  try {
    response = await fetch("/api/chat", {
      method: "POST",
      headers,
      signal: options.signal,
      body: JSON.stringify({
        conversationId: options.conversationId ?? null,
        message: options.message,
        clientRequestId: options.clientRequestId ?? null,
      }),
    });
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === "AbortError";
    const apiErr = new ApiClientError({
      code: isAbort ? "ABORTED" : "NETWORK_ERROR",
      statusCode: 0,
      message: isAbort
        ? "Generation stopped."
        : err instanceof Error
          ? err.message
          : "Network request failed.",
    });
    const finalSnap: StreamedChatSnapshot = {
      conversationId: options.conversationId ?? null,
      runId: null,
      phase: "failed",
      text: "",
      activities: [],
      tools: [],
      confirmations: [],
      error: isAbort ? null : apiErr,
      aborted: isAbort,
    };
    options.onUpdate?.(finalSnap);
    return finalSnap;
  }

  const headerConversationId =
    response.headers.get("x-conversation-id") ?? options.conversationId ?? null;
  if (headerConversationId) {
    options.onConversationId?.(headerConversationId);
  }

  if (!response.ok) {
    let parsedErr: Partial<ApiErrorEnvelope> | null = null;
    try {
      parsedErr = (await response.json()) as Partial<ApiErrorEnvelope>;
    } catch {
      parsedErr = null;
    }
    const apiErr = new ApiClientError({
      code: parsedErr?.error?.code ?? "INTERNAL",
      statusCode: response.status,
      message: parsedErr?.error?.message ?? `Chat request failed with status ${response.status}.`,
      details: parsedErr?.error?.details,
      requestId: response.headers.get("x-request-id") ?? undefined,
    });
    const failedSnap: StreamedChatSnapshot = {
      conversationId: headerConversationId,
      runId: null,
      phase: "failed",
      text: "",
      activities: [],
      tools: [],
      confirmations: [],
      error: apiErr,
      aborted: false,
    };
    options.onUpdate?.(failedSnap);
    return failedSnap;
  }

  if (!response.body) {
    const missingBodyErr = new ApiClientError({
      code: "INTERNAL",
      statusCode: 500,
      message: "Empty response stream returned from /api/chat.",
    });
    const emptySnap: StreamedChatSnapshot = {
      conversationId: headerConversationId,
      runId: null,
      phase: "failed",
      text: "",
      activities: [],
      tools: [],
      confirmations: [],
      error: missingBodyErr,
      aborted: false,
    };
    options.onUpdate?.(emptySnap);
    return emptySnap;
  }

  let latestSnapshot: StreamedChatSnapshot = {
    conversationId: headerConversationId,
    runId: null,
    phase: "thinking",
    text: "",
    activities: [],
    tools: [],
    confirmations: [],
    error: null,
    aborted: false,
  };
  options.onUpdate?.(latestSnapshot);

  let streamError: ApiClientError | null = null;

  const parsedJsonStream = parseJsonEventStream({
    stream: response.body,
    schema: uiMessageChunkSchema,
  });

  const chunkStream = parsedJsonStream.pipeThrough(
    new TransformStream({
      transform(result, controller) {
        if (!result.success) {
          streamError = new ApiClientError({
            code: "STREAM_PARSE_ERROR",
            statusCode: 500,
            message: result.error.message,
          });
          return;
        }
        if (result.value.type === "error") {
          streamError = new ApiClientError({
            code: "STREAM_ERROR",
            statusCode: 500,
            message: result.value.errorText,
          });
        }
        controller.enqueue(result.value);
      },
    }),
  );

  try {
    const uiMessages = readUIMessageStream<UIMessage>({
      stream: chunkStream,
      onError: (err) => {
        if (!streamError) {
          streamError = new ApiClientError({
            code: "STREAM_ERROR",
            statusCode: 500,
            message: err instanceof Error ? err.message : "Streaming error occurred.",
          });
        }
      },
    });

    for await (const uiMsg of uiMessages) {
      const metadata = uiMsg.metadata as
        { readonly runId?: string; readonly conversationId?: string } | undefined;
      const activities = extractAgentActivities(uiMsg);
      const tools = extractToolLifecycles(uiMsg);
      const confirmations = extractConfirmationActions(uiMsg);
      const text = extractTextFromUIMessage(uiMsg);
      const resolvedConvId = metadata?.conversationId ?? headerConversationId;
      const resolvedRunId = metadata?.runId ?? activities[0]?.runId ?? latestSnapshot.runId;

      if (resolvedConvId && resolvedConvId !== latestSnapshot.conversationId) {
        options.onConversationId?.(resolvedConvId);
      }

      latestSnapshot = {
        conversationId: resolvedConvId,
        runId: resolvedRunId,
        phase: derivePhase({
          activities,
          tools,
          confirmations,
          text,
          isDone: false,
          aborted: false,
          hasError: streamError !== null,
        }),
        text,
        activities,
        tools,
        confirmations,
        error: streamError,
        aborted: false,
      };
      options.onUpdate?.(latestSnapshot);
    }

    const finalPhase = derivePhase({
      activities: latestSnapshot.activities,
      tools: latestSnapshot.tools,
      confirmations: latestSnapshot.confirmations,
      text: latestSnapshot.text,
      isDone: true,
      aborted: false,
      hasError: streamError !== null,
    });

    latestSnapshot = {
      ...latestSnapshot,
      phase: finalPhase,
      error: streamError,
    };
    options.onUpdate?.(latestSnapshot);
    return latestSnapshot;
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === "AbortError";
    const errObj = isAbort
      ? null
      : (streamError ??
        new ApiClientError({
          code: "STREAM_INTERRUPTED",
          statusCode: 500,
          message: err instanceof Error ? err.message : "Response stream interrupted.",
        }));
    latestSnapshot = {
      ...latestSnapshot,
      phase: latestSnapshot.text.trim().length > 0 ? "partially_completed" : "failed",
      error: errObj,
      aborted: isAbort,
    };
    options.onUpdate?.(latestSnapshot);
    return latestSnapshot;
  }
}
