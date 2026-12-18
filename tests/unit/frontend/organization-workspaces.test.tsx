// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarWorkspace } from "@/components/organization/calendar-workspace";
import { ListWorkspace } from "@/components/organization/list-workspace";
import { StickyWallWorkspace } from "@/components/organization/sticky-wall-workspace";
import { karyaApi } from "@/lib/frontend/api-client";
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
  const nowIso = new Date().toISOString();
  return {
    id: overrides.id ?? "task-org-1",
    ownerId: "user-1",
    parentTaskId: null,
    projectId: "work",
    title: "Session 1: Marketing Sprint",
    description: null,
    status: "TODO",
    priority: "MEDIUM",
    dueAt: nowIso,
    scheduledStartAt: nowIso,
    scheduledEndAt: nowIso,
    completedAt: null,
    deletedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    version: 1,
    ...overrides,
  };
}

describe("WP-R4 Organization Workspaces (Calendar, Lists, Sticky Wall)", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders Calendar Day, Week, and Month views with scheduled tasks", async () => {
    vi.spyOn(karyaApi, "listTasks").mockResolvedValue({
      items: [makeTask()],
      pagination: { nextCursor: null, totalCount: 1, limit: 100 },
    });

    renderWithProviders(<CalendarWorkspace />);
    expect(await screen.findByText("Session 1: Marketing Sprint")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "week" }));
    expect(screen.getByText("09:00 AM")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "day" }));
    expect(screen.getByText("Session 1: Marketing Sprint")).toBeInTheDocument();
  });

  it("renders Sticky Wall pastel notes and promotes a note into a real task", async () => {
    const createSpy = vi
      .spyOn(karyaApi, "createTask")
      .mockResolvedValue(makeTask({ id: "from-note", title: "Social Media" }));

    renderWithProviders(<StickyWallWorkspace />);
    expect(screen.getByText("Social Media")).toBeInTheDocument();

    const turnButtons = screen.getAllByRole("button", { name: /Turn into task/i });
    fireEvent.click(turnButtons[0]!);

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ title: "Social Media" }));
    });
  });

  it("renders ListWorkspace filtered by projectId", async () => {
    vi.spyOn(karyaApi, "listTasks").mockResolvedValue({
      items: [
        makeTask({ id: "w1", projectId: "work", title: "Work task" }),
        makeTask({ id: "p1", projectId: "personal", title: "Personal task" }),
      ],
      pagination: { nextCursor: null, totalCount: 2, limit: 100 },
    });

    renderWithProviders(<ListWorkspace listId="work" />);
    expect(await screen.findByText("Work task")).toBeInTheDocument();
    expect(screen.queryByText("Personal task")).not.toBeInTheDocument();
  });
});
