import type { TaskDto, TaskPriority, TaskStatus } from "@/lib/frontend/types";
import type { EffectiveTimeTheme } from "@/lib/frontend/theme";

export type SemanticBadgeVariant =
  "neutral" | "primary" | "success" | "warning" | "danger" | "info";

export const PRIORITY_META: Record<
  TaskPriority,
  { readonly label: string; readonly variant: SemanticBadgeVariant; readonly rank: number }
> = {
  URGENT: { label: "Urgent", variant: "danger", rank: 4 },
  HIGH: { label: "High", variant: "warning", rank: 3 },
  MEDIUM: { label: "Medium", variant: "primary", rank: 2 },
  LOW: { label: "Low", variant: "neutral", rank: 1 },
};

export const STATUS_META: Record<
  TaskStatus,
  { readonly label: string; readonly variant: SemanticBadgeVariant }
> = {
  TODO: { label: "To Do", variant: "neutral" },
  IN_PROGRESS: { label: "In Progress", variant: "info" },
  BLOCKED: { label: "Blocked", variant: "warning" },
  COMPLETED: { label: "Completed", variant: "success" },
};

/**
 * Returns a calm, time-of-day aligned greeting for the Karya Dashboard.
 */
export function getTimeOfDayGreeting(ambient: EffectiveTimeTheme): {
  readonly heading: string;
  readonly subheading: string;
} {
  switch (ambient) {
    case "morning":
      return {
        heading: "Good morning",
        subheading: "Review your focus items and set today's pace.",
      };
    case "afternoon":
      return {
        heading: "Good afternoon",
        subheading: "Keep momentum on active commitments and upcoming work.",
      };
    case "evening":
      return {
        heading: "Good evening",
        subheading: "Wrap up remaining priorities and clear your mind for tomorrow.",
      };
    case "night":
      return {
        heading: "Quiet hours",
        subheading: "Low-glare focus mode. Capture loose ends without the noise.",
      };
    case "neutral":
      return {
        heading: "Workspace",
        subheading: "Focus on today's priorities and upcoming commitments.",
      };
  }
}

export function formatShortDateTime(iso: string | null): string | null {
  if (!iso) {
    return null;
  }
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return null;
  }
  const date = new Date(timestamp);
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatDayHeading(iso: string): string {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) {
    return "Scheduled";
  }
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(timestamp));
}

export function toLocalDatetimeInputValue(iso: string | null): string {
  if (!iso) {
    return "";
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function fromLocalDatetimeInputValue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString();
}

export function isTaskOverdue(task: TaskDto, nowMs = Date.now()): boolean {
  if (task.status === "COMPLETED" || task.deletedAt !== null || !task.dueAt) {
    return false;
  }
  const dueMs = Date.parse(task.dueAt);
  return !Number.isNaN(dueMs) && dueMs < nowMs;
}

export interface TimelineBucket {
  readonly id: string;
  readonly label: string;
  readonly items: readonly TaskDto[];
}

/**
 * Organizes tasks into chronological timeline buckets derived strictly from real backend timestamps
 * (`scheduledStartAt`, `dueAt`, `completedAt`, `createdAt`). Read-oriented helper (CF-03).
 */
export function buildTimelineBuckets(
  tasks: readonly TaskDto[],
  now = new Date(),
): readonly TimelineBucket[] {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfToday = startOfToday + 24 * 60 * 60 * 1000 - 1;

  const overdue: TaskDto[] = [];
  const today: TaskDto[] = [];
  const upcomingMap = new Map<string, { label: string; sortTs: number; items: TaskDto[] }>();
  const completed: TaskDto[] = [];
  const unscheduled: TaskDto[] = [];

  for (const task of tasks) {
    if (task.deletedAt !== null) {
      continue;
    }
    if (task.status === "COMPLETED") {
      completed.push(task);
      continue;
    }

    const primaryIso = task.scheduledStartAt ?? task.dueAt;
    if (!primaryIso) {
      unscheduled.push(task);
      continue;
    }

    const ts = Date.parse(primaryIso);
    if (Number.isNaN(ts)) {
      unscheduled.push(task);
      continue;
    }

    if (ts < now.getTime() && ts < startOfToday) {
      overdue.push(task);
    } else if (ts <= endOfToday) {
      today.push(task);
    } else {
      const date = new Date(ts);
      const dayKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
        date.getDate(),
      ).padStart(2, "0")}`;
      const existing = upcomingMap.get(dayKey);
      if (existing) {
        existing.items.push(task);
      } else {
        upcomingMap.set(dayKey, {
          label: formatDayHeading(primaryIso),
          sortTs: new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(),
          items: [task],
        });
      }
    }
  }

  const byChronological = (a: TaskDto, b: TaskDto) => {
    const tsA = Date.parse(a.scheduledStartAt ?? a.dueAt ?? a.createdAt);
    const tsB = Date.parse(b.scheduledStartAt ?? b.dueAt ?? b.createdAt);
    return tsA - tsB;
  };

  const buckets: TimelineBucket[] = [];
  if (overdue.length > 0) {
    buckets.push({ id: "overdue", label: "Overdue", items: [...overdue].sort(byChronological) });
  }
  if (today.length > 0) {
    buckets.push({ id: "today", label: "Today", items: [...today].sort(byChronological) });
  }

  const upcomingSorted = [...upcomingMap.entries()].sort((a, b) => a[1].sortTs - b[1].sortTs);
  for (const [dayKey, group] of upcomingSorted) {
    buckets.push({
      id: `upcoming-${dayKey}`,
      label: group.label,
      items: [...group.items].sort(byChronological),
    });
  }

  if (unscheduled.length > 0) {
    buckets.push({
      id: "unscheduled",
      label: "Unscheduled",
      items: [...unscheduled].sort(byChronological),
    });
  }

  if (completed.length > 0) {
    buckets.push({
      id: "completed",
      label: "Completed",
      items: [...completed].sort(
        (a, b) =>
          Date.parse(b.completedAt ?? b.updatedAt) - Date.parse(a.completedAt ?? a.updatedAt),
      ),
    });
  }

  return buckets;
}
