"use client";

import { Badge } from "@/components/ui/badge";
import { PRIORITY_META, STATUS_META } from "@/lib/frontend/tasks/task-formatting";
import type { TaskPriority, TaskStatus } from "@/lib/frontend/types";

export function PriorityBadge({ priority }: { readonly priority: TaskPriority }) {
  const meta = PRIORITY_META[priority];
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

export function StatusBadge({ status }: { readonly status: TaskStatus }) {
  const meta = STATUS_META[status];
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}
