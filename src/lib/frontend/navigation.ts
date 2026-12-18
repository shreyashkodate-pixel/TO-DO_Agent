export type NavRouteId =
  | "today"
  | "upcoming"
  | "calendar"
  | "sticky-wall"
  | "inbox"
  | "tasks"
  | "timeline"
  | "completed"
  | "trash"
  | "settings";

export interface NavRouteItem {
  readonly id: NavRouteId;
  readonly label: string;
  readonly href: string;
  readonly description: string;
  readonly group: "primary" | "secondary" | "settings";
  readonly shortcut?: string;
}

export const KARYA_NAV_ITEMS: readonly NavRouteItem[] = [
  {
    id: "upcoming",
    label: "Upcoming",
    href: "/upcoming",
    description: "Today, Tomorrow, and This Week task schedule",
    group: "primary",
    shortcut: "G U",
  },
  {
    id: "today",
    label: "Today",
    href: "/today",
    description: "Tasks due or scheduled for today",
    group: "primary",
    shortcut: "G T",
  },
  {
    id: "calendar",
    label: "Calendar",
    href: "/calendar",
    description: "Day, Week, and Month schedule view",
    group: "primary",
    shortcut: "G K",
  },
  {
    id: "sticky-wall",
    label: "Sticky Wall",
    href: "/sticky-wall",
    description: "Pastel note workspace and task capture",
    group: "primary",
    shortcut: "G S",
  },
  {
    id: "inbox",
    label: "Inbox",
    href: "/inbox",
    description: "Unscheduled and newly captured tasks",
    group: "secondary",
    shortcut: "G I",
  },
  {
    id: "tasks",
    label: "All Tasks",
    href: "/tasks",
    description: "Full active task list with search, filter, and sort",
    group: "secondary",
    shortcut: "G A",
  },
  {
    id: "timeline",
    label: "Timeline",
    href: "/timeline",
    description: "Chronological schedule projection over task timestamps",
    group: "secondary",
    shortcut: "G L",
  },
  {
    id: "completed",
    label: "Completed",
    href: "/completed",
    description: "Finished task history and reopen controls",
    group: "secondary",
    shortcut: "G C",
  },
  {
    id: "trash",
    label: "Trash",
    href: "/trash",
    description: "Soft-deleted tasks with restore and confirmed purge",
    group: "secondary",
  },
  {
    id: "settings",
    label: "Settings",
    href: "/settings",
    description: "Voice, accessibility, and local workspace preferences",
    group: "settings",
  },
];

export function findNavItemByPath(pathname: string): NavRouteItem {
  if (pathname === "/") {
    return KARYA_NAV_ITEMS.find((item) => item.id === "today")!;
  }
  const exact = KARYA_NAV_ITEMS.find((item) => item.href === pathname);
  if (exact) return exact;
  return KARYA_NAV_ITEMS.find((item) => item.id === "today")!;
}
