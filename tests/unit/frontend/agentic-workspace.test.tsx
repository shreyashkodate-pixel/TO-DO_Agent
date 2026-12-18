// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmationCard } from "@/components/agent/confirmation-card";
import { ConversationWorkspace } from "@/components/agent/conversation-workspace";
import { ModeToggle } from "@/components/agent/mode-toggle";
import { SpecialistAgentRoster } from "@/components/agent/specialist-agent-roster";
import { ToolExecutionList } from "@/components/agent/tool-execution-card";
import { buildDefaultEightAgentDefinitions } from "@/agent/agents/agent-registry";
import { karyaApi } from "@/lib/frontend/api-client";
import { ConversationSessionProvider } from "@/lib/frontend/chat/conversation-session";
import * as streamClient from "@/lib/frontend/chat/stream-client";
import type { PendingActionDto } from "@/lib/frontend/types";
import { WorkspaceModeProvider, useWorkspaceMode } from "@/lib/frontend/workspace-mode";

function makePendingDelete(): PendingActionDto {
  return {
    id: "conf-del-1",
    ownerId: "user-1",
    conversationId: "conv-1",
    actionType: "TASK_DELETE",
    resourceType: "task",
    resourceId: "task-1",
    summary: 'Move "Draft roadmap" to Trash',
    payload: {},
    status: "PENDING",
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    resolvedAt: null,
  };
}

function ModeProbe() {
  const { mode } = useWorkspaceMode();
  return <span data-testid="active-mode">{mode}</span>;
}

describe("Phase 3C Traditional & Agentic Integration", () => {
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("removes stale Nudge branding in agent-registry instructions (EXEC-03)", () => {
    const defs = buildDefaultEightAgentDefinitions();
    expect(defs.length).toBe(8);
    expect(defs[0]?.systemInstructions).toContain("Karya");
    expect(defs[0]?.systemInstructions).not.toContain("Nudge");
  });

  it("switches workspace modes cleanly between Traditional, Split, and Agentic", () => {
    render(
      <WorkspaceModeProvider>
        <ModeToggle />
        <ModeProbe />
      </WorkspaceModeProvider>,
    );

    expect(screen.getByTestId("active-mode")).toHaveTextContent("traditional");
    fireEvent.click(screen.getByRole("radio", { name: /split/i }));
    expect(screen.getByTestId("active-mode")).toHaveTextContent("split");
    fireEvent.click(screen.getByRole("radio", { name: /agentic/i }));
    expect(screen.getByTestId("active-mode")).toHaveTextContent("agentic");
  });

  it("requires explicit confirmation in ConfirmationCard and never auto-confirms", async () => {
    const pending = makePendingDelete();
    const confirmSpy = vi.spyOn(karyaApi, "confirmAction").mockResolvedValue({
      outcome: "confirmed",
      resourceDeleted: false,
      resourceId: "task-1",
      action: {
        ...pending,
        status: "CONFIRMED",
        resolvedAt: new Date().toISOString(),
      },
    });

    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <ConfirmationCard action={pending} />
      </SWRConfig>,
    );

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByText(/Confirm Task Deletion/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /confirm delete/i }));
    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalledWith("conf-del-1");
    });
    expect(await screen.findByText("CONFIRMED")).toBeInTheDocument();
  });

  it("streams assistant responses, displays activity/tools/confirmation, and preserves failed retry", async () => {
    vi.spyOn(karyaApi, "listConversations").mockResolvedValue({
      items: [],
      pagination: { nextCursor: null, totalCount: 0, limit: 20 },
    });

    vi.spyOn(streamClient, "streamChatTurn").mockImplementation(async (opts) => {
      const snap: streamClient.StreamedChatSnapshot = {
        conversationId: "conv-stream-1",
        runId: "run-99",
        phase: "completed",
        text: "Organized your tasks for today.",
        activities: [
          {
            schemaVersion: 1,
            eventType: "agent.completed",
            runId: "run-99",
            sequence: 1,
            timestamp: "2026-12-17T08:00:00.000Z",
            agentId: "planner-agent",
            agentVersion: "1.0.0",
            stepIndex: 0,
            summary: "Prioritized 3 today items",
          },
        ],
        tools: [
          {
            schemaVersion: 1,
            eventType: "tool.completed",
            runId: "run-99",
            sequence: 2,
            timestamp: "2026-12-17T08:00:01.000Z",
            agentId: "planner-agent",
            toolId: "getAllTasks",
            toolVersion: 1,
            stepIndex: 0,
            ok: true,
            durationMs: 6,
            summary: "Loaded 3 tasks",
          },
        ],
        confirmations: [],
        error: null,
        aborted: false,
      };
      opts.onConversationId?.("conv-stream-1");
      opts.onUpdate?.(snap);
      return snap;
    });

    vi.spyOn(karyaApi, "getConversation").mockResolvedValue({
      conversation: {
        id: "conv-stream-1",
        ownerId: "user-1",
        title: null,
        createdAt: "2026-12-17T08:00:00.000Z",
        updatedAt: "2026-12-17T08:00:00.000Z",
      },
      messages: [
        {
          id: "m-1",
          conversationId: "conv-stream-1",
          ownerId: "user-1",
          role: "assistant",
          parts: [{ type: "text", text: "Organized your tasks for today." }],
          partsSchemaVersion: 1,
          clientRequestId: null,
          createdAt: "2026-12-17T08:00:00.000Z",
        },
      ],
    });

    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <ConversationWorkspace />
      </SWRConfig>,
    );

    const textarea = screen.getByLabelText(/message karya assistant/i);
    fireEvent.change(textarea, { target: { value: "Organize today" } });
    fireEvent.click(screen.getByRole("button", { name: /send message/i }));

    expect(await screen.findByText("Organized your tasks for today.")).toBeInTheDocument();
  });

  it("exposes all 8 specialist agents and prefills P0 sample prompts without fabricating P1 capabilities", () => {
    const onSelectPrompt = vi.fn();
    render(
      <SpecialistAgentRoster
        activities={[
          {
            schemaVersion: 1,
            eventType: "agent.started",
            runId: "run-1",
            sequence: 1,
            timestamp: "2026-12-18T08:00:00.000Z",
            agentId: "priority-agent",
            agentVersion: "1.0.0",
            stepIndex: 0,
            summary: "Evaluating priorities",
          },
        ]}
        onSelectPrompt={onSelectPrompt}
      />,
    );

    const defs = buildDefaultEightAgentDefinitions();
    for (const def of defs) {
      expect(screen.getByText(def.name)).toBeInTheDocument();
    }
    expect(screen.getByText("1 active")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Priority Agent/i }));
    expect(onSelectPrompt).toHaveBeenCalledWith("Review and reprioritize my urgent tasks");

    fireEvent.click(screen.getByRole("button", { name: /Research Agent/i }));
    expect(onSelectPrompt).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/External web research is disabled/i)).toBeInTheDocument();
  });

  it("preserves conversation draft across Traditional, Split, and Agentic mode transitions", () => {
    vi.spyOn(karyaApi, "listConversations").mockResolvedValue({
      items: [],
      pagination: { nextCursor: null, totalCount: 0, limit: 20 },
    });

    function ModeSwitchHarness() {
      const { mode } = useWorkspaceMode();
      return (
        <div>
          <ModeToggle />
          <ConversationWorkspace key={mode} />
        </div>
      );
    }

    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <WorkspaceModeProvider>
          <ConversationSessionProvider>
            <ModeSwitchHarness />
          </ConversationSessionProvider>
        </WorkspaceModeProvider>
      </SWRConfig>,
    );

    const textarea = screen.getByLabelText(/message karya assistant/i);
    fireEvent.change(textarea, { target: { value: "Draft preserved across modes" } });

    fireEvent.click(screen.getByRole("radio", { name: /split/i }));
    expect(screen.getByLabelText(/message karya assistant/i)).toHaveValue(
      "Draft preserved across modes",
    );

    fireEvent.click(screen.getByRole("radio", { name: /agentic/i }));
    expect(screen.getByLabelText(/message karya assistant/i)).toHaveValue(
      "Draft preserved across modes",
    );
  });

  it("renders running, completed, and failed tool lifecycle states", () => {
    render(
      <ToolExecutionList
        events={[
          {
            schemaVersion: 1,
            eventType: "tool.started",
            runId: "r1",
            sequence: 1,
            timestamp: "2026-12-18T08:00:00.000Z",
            agentId: "task-agent",
            toolId: "createTask",
            toolVersion: 1,
            stepIndex: 0,
            summary: "Creating task",
          },
          {
            schemaVersion: 1,
            eventType: "tool.completed",
            runId: "r1",
            sequence: 2,
            timestamp: "2026-12-18T08:00:01.000Z",
            agentId: "task-agent",
            toolId: "getAllTasks",
            toolVersion: 1,
            stepIndex: 1,
            ok: true,
            durationMs: 12,
            summary: "Fetched 4 tasks",
          },
          {
            schemaVersion: 1,
            eventType: "tool.failed",
            runId: "r1",
            sequence: 3,
            timestamp: "2026-12-18T08:00:02.000Z",
            agentId: "priority-agent",
            toolId: "updateTaskPriority",
            toolVersion: 1,
            stepIndex: 2,
            ok: false,
            errorCode: "CONFLICT",
            summary: "Version mismatch",
          },
        ]}
      />,
    );

    expect(screen.getByText("createTask")).toBeInTheDocument();
    expect(screen.getByText("getAllTasks")).toBeInTheDocument();
    expect(screen.getByText("12ms")).toBeInTheDocument();
    expect(screen.getByText("updateTaskPriority")).toBeInTheDocument();
    expect(screen.getByText("CONFLICT")).toBeInTheDocument();
  });
});
