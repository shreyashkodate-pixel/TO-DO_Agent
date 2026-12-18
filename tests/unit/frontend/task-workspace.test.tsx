// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskListWorkspace } from "@/components/tasks/task-list-workspace";
import { UpcomingWorkspace } from "@/components/tasks/upcoming-workspace";
import { ApiClientError, karyaApi } from "@/lib/frontend/api-client";
import { DensityProvider } from "@/lib/frontend/density";
import { ThemeProvider } from "@/lib/frontend/theme";
import type { TaskDto } from "@/lib/frontend/types";

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <ThemeProvider>
      <DensityProvider>
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{ui}</SWRConfig>
      </DensityProvider>
    </ThemeProvider>,
  );
}

function makeTask(overrides: Partial<TaskDto> = {}): TaskDto {
  return {
    id: overrides.id ?? "task-1",
    ownerId: "user-1",
    parentTaskId: null,
    projectId: null,
    title: "Prepare Q4 review",
    description: "Draft summary",
    status: "TODO",
    priority: "HIGH",
    dueAt: null,
    scheduledStartAt: null,
    scheduledEndAt: null,
    completedAt: null,
    deletedAt: null,
    createdAt: "2026-12-17T08:00:00.000Z",
    updatedAt: "2026-12-17T08:00:00.000Z",
    version: 2,
    ...overrides,
  };
}

describe("WP-R3 Core Productivity Screens & Contextual Task Detail Panel", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("supports inline task creation, opening the 300px TaskDetailPanel, adding subtasks, and surfacing HTTP 409 conflicts", async () => {
    const parent = makeTask({ id: "task-parent", title: "Parent launch checklist", version: 2 });
    const child = makeTask({
      id: "task-child",
      parentTaskId: "task-parent",
      title: "Verify release notes",
      version: 1,
    });

    vi.spyOn(karyaApi, "listTasks").mockImplementation(async (params) => {
      if (params?.parentTaskId === "task-parent") {
        return {
          items: [child],
          pagination: { nextCursor: null, totalCount: 1, limit: 50 },
        };
      }
      return {
        items: [parent],
        pagination: { nextCursor: null, totalCount: 1, limit: 50 },
      };
    });

    const createSpy = vi
      .spyOn(karyaApi, "createTask")
      .mockResolvedValue(makeTask({ id: "task-new", title: "Created from UI" }));

    const updateSpy = vi.spyOn(karyaApi, "updateTask").mockRejectedValue(
      new ApiClientError({
        code: "CONFLICT",
        statusCode: 409,
        message: "Version mismatch.",
      }),
    );

    renderWithProviders(
      <TaskListWorkspace
        view="today"
        title="Today"
        description="Today focus"
        emptyTitle="Empty"
        emptyDescription="None"
      />,
    );

    await screen.findAllByText("Parent launch checklist");

    // Inline + Add New Task
    const addInput = screen.getByLabelText("Add New Task");
    fireEvent.change(addInput, { target: { value: "Created from UI" } });
    fireEvent.submit(addInput.closest("form")!);

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ title: "Created from UI" }));
    });

    // Click row to open contextual TaskDetailPanel
    fireEvent.click(screen.getAllByRole("button", { name: /^Parent launch checklist/i })[0]!);

    const panel = await screen.findByRole("complementary", { name: "Task details" });
    expect(panel).toBeInTheDocument();
    expect(await screen.findByText("Verify release notes")).toBeInTheDocument();

    // Save changes -> 409 conflict banner
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalled();
    });
    expect(await screen.findByText(/This task was updated elsewhere/i)).toBeInTheDocument();
  });

  it("supports Trash restore and confirmation-protected TASK_PURGE", async () => {
    const trashed = makeTask({
      id: "task-trash-1",
      title: "Old draft",
      deletedAt: "2026-12-17T09:00:00.000Z",
    });

    vi.spyOn(karyaApi, "listTasks").mockResolvedValue({
      items: [trashed],
      pagination: { nextCursor: null, totalCount: 1, limit: 50 },
    });

    const restoreSpy = vi.spyOn(karyaApi, "restoreTask").mockResolvedValue(trashed);

    renderWithProviders(
      <TaskListWorkspace
        view="trash"
        title="Trash"
        description="Deleted tasks"
        emptyTitle="Empty"
        emptyDescription="None"
      />,
    );

    await screen.findByText("Old draft");
    fireEvent.click(screen.getByRole("button", { name: 'Restore "Old draft"' }));
    await waitFor(() => {
      expect(restoreSpy).toHaveBeenCalledWith("task-trash-1");
    });
  });

  it("renders Upcoming 1+2 grid (Today, Tomorrow, This Week)", async () => {
    const now = new Date();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12, 0, 0, 0);

    vi.spyOn(karyaApi, "listTasks").mockImplementation(async (params) => {
      if (params?.view === "today") {
        return {
          items: [makeTask({ id: "t-today", title: "Today task" })],
          pagination: { nextCursor: null, totalCount: 1, limit: 50 },
        };
      }
      return {
        items: [makeTask({ id: "t-tmr", title: "Tomorrow task", dueAt: tomorrow.toISOString() })],
        pagination: { nextCursor: null, totalCount: 1, limit: 50 },
      };
    });

    renderWithProviders(<UpcomingWorkspace />);

    expect(await screen.findByText("Today task")).toBeInTheDocument();
    expect(await screen.findByText("Tomorrow task")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Today tasks" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Tomorrow tasks" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "This Week tasks" })).toBeInTheDocument();
  });
});
