"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  Inbox,
  ListTodo,
  Menu,
  Plus,
  Search,
  Settings,
  Sparkles,
  StickyNote,
  Sun,
  Trash2,
} from "lucide-react";
import { FloatingAssistant } from "@/components/agent/floating-assistant";
import { ModeToggle } from "@/components/agent/mode-toggle";
import { ConversationSessionProvider } from "@/lib/frontend/chat/conversation-session";
import { cn } from "@/lib/frontend/cn";
import { useTaskList } from "@/lib/frontend/hooks/use-tasks";
import { findNavItemByPath, KARYA_NAV_ITEMS, type NavRouteId } from "@/lib/frontend/navigation";
import {
  LIST_COLOR_SWATCHES,
  SEEDED_V2_LISTS,
  SEEDED_V2_TAGS,
  type KaryaListPresentation,
  type KaryaTagPresentation,
  type PastelToken,
} from "@/lib/frontend/v2-presentation-state";
import { useWorkspaceMode } from "@/lib/frontend/workspace-mode";

const LazyQuickCreateDialog = dynamic(
  () => import("@/components/tasks/quick-create-dialog").then((mod) => mod.QuickCreateDialog),
  { ssr: false, loading: () => null },
);

const LazyConversationWorkspace = dynamic(
  () =>
    import("@/components/agent/conversation-workspace").then((mod) => mod.ConversationWorkspace),
  { ssr: false, loading: () => null },
);

const LazyExpandableCommandBar = dynamic(
  () => import("@/components/agent/expandable-command-bar").then((mod) => mod.ExpandableCommandBar),
  { ssr: false, loading: () => null },
);

const NAV_ICONS: Record<NavRouteId, React.ComponentType<{ className?: string }>> = {
  upcoming: CalendarClock,
  today: Sun,
  calendar: Calendar,
  "sticky-wall": StickyNote,
  inbox: Inbox,
  tasks: ListTodo,
  timeline: Clock,
  completed: CheckCircle2,
  trash: Trash2,
  settings: Settings,
};

export interface KaryaAppShellProps {
  readonly children: React.ReactNode;
}

export function KaryaAppShell({ children }: KaryaAppShellProps) {
  const pathname = usePathname() || "/";
  const activeRoute = findNavItemByPath(pathname);
  const { mode, setMode } = useWorkspaceMode();

  const [pushed, setPushed] = useState(false);

  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  // Temporary in-memory presentation state for Lists & Tags (no localStorage per PO Section 4)
  const [lists, setLists] = useState<readonly KaryaListPresentation[]>(SEEDED_V2_LISTS);
  const [addingList, setAddingList] = useState(false);
  const [newListName, setNewListName] = useState("");
  const [newListColor, setNewListColor] = useState<PastelToken>("cyan");
  const [tags, setTags] = useState<readonly KaryaTagPresentation[]>(SEEDED_V2_TAGS);
  const [addingTag, setAddingTag] = useState(false);
  const [newTagName, setNewTagName] = useState("");

  const mainRef = useRef<HTMLElement>(null);
  const pushBtnRef = useRef<HTMLButtonElement>(null);

  const primaryItems = useMemo(
    () => KARYA_NAV_ITEMS.filter((item) => item.group === "primary"),
    [],
  );
  const secondaryItems = useMemo(
    () => KARYA_NAV_ITEMS.filter((item) => item.group === "secondary"),
    [],
  );

  const allTasksQuery = useTaskList({ view: "all", limit: 100 });
  const navCounts = useMemo(() => {
    const items = allTasksQuery.data?.items ?? [];
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    const endMs = endOfToday.getTime();

    let today = 0;
    let upcoming = 0;
    let inbox = 0;
    const byList: Record<string, number> = {};

    for (const t of items) {
      if (t.status === "COMPLETED") continue;
      const targetIso = t.scheduledStartAt ?? t.dueAt;
      if (!targetIso) {
        inbox += 1;
      } else {
        upcoming += 1;
        const ms = Date.parse(targetIso);
        if (!Number.isNaN(ms) && ms <= endMs) {
          today += 1;
        }
      }
      if (t.projectId) {
        byList[t.projectId] = (byList[t.projectId] ?? 0) + 1;
      }
    }

    return {
      hasData: Boolean(allTasksQuery.data),
      today,
      upcoming,
      inbox,
      tasks: allTasksQuery.data?.pagination.totalCount ?? items.length,
      byList,
    };
  }, [allTasksQuery.data]);

  // Keyboard shortcuts: Cmd/Ctrl+K for search/command bar, Escape closes Push-Back Menu
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if (e.key === "Escape" && pushed) {
        e.preventDefault();
        setPushed(false);
        pushBtnRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pushed]);

  // Apply inert on pushed main workspace so keyboard/SR focus stays inside Push-Back Menu while keeping header menu button enabled
  useEffect(() => {
    const el = mainRef.current as (HTMLElement & { inert?: boolean }) | null;
    if (!el) return;
    el.inert = pushed;
  }, [pushed]);

  const breadcrumbLabel = useMemo(() => {
    if (pathname.startsWith("/lists/")) {
      const slug = pathname.replace("/lists/", "");
      const matched = lists.find((l) => l.id === slug);
      return matched ? matched.name : slug;
    }
    return activeRoute.label;
  }, [pathname, lists, activeRoute.label]);

  const handleAddList = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newListName.trim();
    if (!trimmed) return;
    const slug = trimmed
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    const swatchObj =
      LIST_COLOR_SWATCHES.find((s) => s.id === newListColor) ?? LIST_COLOR_SWATCHES[1]!;
    const next: KaryaListPresentation = {
      id: slug || `list-${lists.length + 1}`,
      name: trimmed,
      color: newListColor,
      swatchHex: swatchObj.swatchHex,
      pillBg: swatchObj.pillBg,
      pillFg: swatchObj.pillFg,
      sampleCount: 0,
      href: `/lists/${slug || `list-${lists.length + 1}`}`,
    };
    setLists((prev) => [...prev, next]);
    setNewListName("");
    setAddingList(false);
  };

  const handleDelegateFromCommandBar = (prompt: string) => {
    setPendingPrompt(prompt);
    if (mode === "traditional") {
      setAssistantOpen(true);
    } else if (mode === "split" || mode === "agentic") {
      setMode(mode);
    }
  };

  const isNavItemActive = (href: string, id: NavRouteId) => {
    if (pathname === "/" && id === "today") return true;
    return pathname === href;
  };

  return (
    <ConversationSessionProvider onTriggerAssistant={handleDelegateFromCommandBar}>
      <div className="karya-stage">
        <div className="karya-wrap">
          {/* Black Push-Back Menu Underlay (Only visible when menu button is clicked) */}
          <aside
            aria-label="Workspace quick switcher"
            aria-hidden={!pushed}
            className="karya-back-menu"
          >
            <div className="mb-4 flex items-center justify-between">
              <Link
                href="/"
                tabIndex={pushed ? 0 : -1}
                className="text-[22px] font-bold tracking-[-0.03em] text-white transition-transform duration-150 hover:scale-[1.03] active:scale-95"
              >
                karya<span className="text-[#a9cfe0]">.</span>
              </Link>
              <button
                type="button"
                onClick={() => setPushed(false)}
                tabIndex={pushed ? 0 : -1}
                aria-label="Close workspace menu"
                className="flex size-8 cursor-pointer items-center justify-center rounded-[8px] text-[13px] text-[#d1d5db] transition-[transform,background-color,color] duration-200 hover:rotate-90 hover:scale-110 hover:bg-[#3b4049] hover:text-white active:scale-90"
              >
                ✕
              </button>
            </div>

            {/* Search Input */}
            <div className="mb-3">
              <button
                type="button"
                onClick={() => {
                  setPushed(false);
                  setCommandOpen(true);
                }}
                tabIndex={pushed ? 0 : -1}
                aria-label="Search tasks and commands"
                className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-[8px] border border-[#3b4049] bg-[#1e2126] px-2.5 text-[12px] text-[#d1d5db] transition-colors hover:border-[#525866] hover:text-white"
              >
                <Search className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Search</span>
                <kbd
                  aria-hidden="true"
                  className="ml-auto rounded bg-[#3b4049] px-1.5 py-0.5 text-[10px] font-medium text-[#d1d5db]"
                >
                  ⌘K
                </kbd>
              </button>
            </div>

            <span className="mt-1 mb-1 text-[10px] font-semibold tracking-[0.08em] text-[#9ca3af]">
              TASKS
            </span>
            <nav aria-label="Workspace views" className="flex flex-col gap-0.5">
              {[...primaryItems, ...secondaryItems].map((item) => {
                const Icon = NAV_ICONS[item.id];
                const active = isNavItemActive(item.href, item.id);
                const count = !navCounts.hasData
                  ? null
                  : item.id === "today"
                    ? navCounts.today
                    : item.id === "upcoming"
                      ? navCounts.upcoming
                      : item.id === "inbox"
                        ? navCounts.inbox
                        : item.id === "tasks"
                          ? navCounts.tasks
                          : null;
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    tabIndex={pushed ? 0 : -1}
                    className={cn(
                      "group flex min-h-[36px] items-center gap-3 rounded-[8px] px-3 py-1.5 text-[13px] transition-[transform,background-color,color] duration-150 hover:translate-x-0.5 active:scale-[0.98]",
                      active
                        ? "bg-[#3b4049] font-semibold text-white"
                        : "text-[#e5e7eb] hover:bg-[#3b4049]",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {count !== null && count > 0 ? (
                      <span
                        className="rounded-[5px] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums"
                        style={
                          item.id === "today"
                            ? {
                                backgroundColor: "var(--pastel-cyan-bg)",
                                color: "var(--pastel-cyan-fg)",
                              }
                            : item.id === "upcoming"
                              ? {
                                  backgroundColor: "var(--pastel-yellow-bg)",
                                  color: "var(--pastel-yellow-fg)",
                                }
                              : {
                                  backgroundColor: "#3b4049",
                                  color: "#e5e7eb",
                                }
                        }
                      >
                        {count}
                      </span>
                    ) : null}
                    {item.shortcut ? (
                      <span
                        aria-hidden="true"
                        className="hidden font-mono text-[10px] text-[#9ca3af] opacity-0 transition-opacity group-hover:opacity-100 sm:inline"
                      >
                        {item.shortcut}
                      </span>
                    ) : null}
                  </Link>
                );
              })}
            </nav>

            <span className="mt-4 mb-1 text-[10px] font-semibold tracking-[0.08em] text-[#9ca3af]">
              LISTS
            </span>
            {lists.map((list) => {
              const active = pathname === list.href;
              const listCount = navCounts.hasData ? (navCounts.byList[list.id] ?? 0) : null;
              return (
                <Link
                  key={list.id}
                  href={list.href}
                  tabIndex={pushed ? 0 : -1}
                  className={cn(
                    "flex min-h-[36px] items-center gap-3 rounded-[8px] px-3 py-1.5 text-[13px] transition-[transform,background-color,color] duration-150 hover:translate-x-0.5 active:scale-[0.98]",
                    active
                      ? "bg-[#3b4049] font-semibold text-white"
                      : "text-[#e5e7eb] hover:bg-[#3b4049]",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="size-2.5 shrink-0 rounded-[3px]"
                    style={{ backgroundColor: list.swatchHex }}
                  />
                  <span className="min-w-0 flex-1 truncate">{list.name}</span>
                  {listCount !== null && listCount > 0 ? (
                    <span
                      className="rounded-[5px] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums"
                      style={{ backgroundColor: list.pillBg, color: list.pillFg }}
                    >
                      {listCount}
                    </span>
                  ) : null}
                </Link>
              );
            })}

            {addingList ? (
              <form
                onSubmit={handleAddList}
                className="mt-1 flex flex-col gap-2 rounded-[8px] border border-[#3b4049] bg-[#1e2126] p-2.5"
              >
                <input
                  type="text"
                  value={newListName}
                  onChange={(e) => setNewListName(e.target.value)}
                  placeholder="List Name"
                  aria-label="New list name"
                  maxLength={40}
                  autoFocus
                  className="h-8 rounded-[6px] border border-[#3b4049] bg-[#25282e] px-2 text-[12px] text-white placeholder:text-[#9ca3af] focus:border-[#a9cfe0] focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {LIST_COLOR_SWATCHES.map((swatch) => (
                    <button
                      key={swatch.id}
                      type="button"
                      onClick={() => setNewListColor(swatch.id)}
                      aria-label={`Select ${swatch.label} color`}
                      className={cn(
                        "size-5 cursor-pointer rounded-[5px] transition-transform",
                        newListColor === swatch.id &&
                          "scale-110 ring-2 ring-white ring-offset-1 ring-offset-[#1e2126]",
                      )}
                      style={{ backgroundColor: swatch.swatchHex }}
                    />
                  ))}
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAddingList(false)}
                    className="cursor-pointer rounded px-2 py-1 text-[11px] text-[#d1d5db] hover:text-white"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="cursor-pointer rounded bg-white px-2.5 py-1 text-[11px] font-medium text-[#25282e]"
                  >
                    Add
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setAddingList(true)}
                tabIndex={pushed ? 0 : -1}
                className="flex min-h-[34px] cursor-pointer items-center gap-3 rounded-[8px] px-3 py-1.5 text-[12px] text-[#d1d5db] transition-colors hover:bg-[#3b4049] hover:text-white"
              >
                <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Add New List</span>
              </button>
            )}

            <span className="mt-4 mb-1 text-[10px] font-semibold tracking-[0.08em] text-[#9ca3af]">
              TAGS
            </span>
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <span
                  key={tag.id}
                  className="inline-flex items-center rounded-[5px] px-2 py-1 text-[11px] font-medium"
                  style={{ backgroundColor: tag.bgHex, color: tag.fgHex }}
                >
                  {tag.name}
                </span>
              ))}

              {addingTag ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = newTagName.trim();
                    if (!trimmed) return;
                    const swatch =
                      LIST_COLOR_SWATCHES[tags.length % LIST_COLOR_SWATCHES.length] ??
                      LIST_COLOR_SWATCHES[0]!;
                    setTags((prev) => [
                      ...prev,
                      {
                        id: `tag-${prev.length + 1}`,
                        name: trimmed,
                        color: swatch.id,
                        bgHex: swatch.pillBg,
                        fgHex: swatch.pillFg,
                      },
                    ]);
                    setNewTagName("");
                    setAddingTag(false);
                  }}
                  className="inline-flex items-center gap-1"
                >
                  <input
                    type="text"
                    value={newTagName}
                    onChange={(e) => setNewTagName(e.target.value)}
                    placeholder="Tag…"
                    aria-label="New tag name"
                    autoFocus
                    className="h-6 w-20 rounded-[5px] border border-[#3b4049] bg-[#25282e] px-1.5 text-[11px] text-white"
                  />
                  <button
                    type="submit"
                    className="cursor-pointer rounded-[5px] bg-white px-2 py-0.5 text-[10px] font-medium text-[#25282e]"
                  >
                    Add
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingTag(true)}
                  tabIndex={pushed ? 0 : -1}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[5px] bg-[#3b4049] px-2 py-1 text-[11px] font-medium text-[#e5e7eb] transition-colors hover:bg-[#4b515c] hover:text-white"
                >
                  <Plus className="size-3" aria-hidden="true" />
                  <span>Add Tag</span>
                </button>
              )}
            </div>

            <div className="mt-auto pt-4">
              <Link
                href="/settings"
                tabIndex={pushed ? 0 : -1}
                className={cn(
                  "flex min-h-[38px] items-center gap-3 rounded-[8px] px-3 py-1.5 text-[13px] transition-[transform,background-color,color] duration-150 hover:translate-x-0.5 active:scale-[0.98]",
                  pathname === "/settings"
                    ? "bg-[#3b4049] font-semibold text-white"
                    : "text-[#e5e7eb] hover:bg-[#3b4049]",
                )}
              >
                <Settings className="size-4 shrink-0" aria-hidden="true" />
                <span>Settings</span>
              </Link>
            </div>
          </aside>

          {/* Main Application Frame (Full Screen; Shifts & Scales on Push-Back) */}
          <div className={cn("karya-app-frame", pushed && "is-pushed")}>
            {/* Main Workspace Column */}
            <div className="flex min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
              {/* 64px Minimalist Top Bar */}
              <header className="flex h-16 shrink-0 items-center gap-2 border-b border-[var(--border-hairline)] px-3 sm:px-6">
                <button
                  ref={pushBtnRef}
                  type="button"
                  onClick={() => setPushed((prev) => !prev)}
                  aria-label="Toggle navigation menu"
                  aria-expanded={pushed}
                  className="flex size-11 cursor-pointer items-center justify-center rounded-[7px] text-[var(--fg-secondary)] transition-[transform,background-color,color] duration-150 hover:scale-105 hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] active:scale-95"
                >
                  <Menu className="size-4" aria-hidden="true" />
                </button>

                <span className="min-w-0 truncate text-[12px] text-[var(--fg-muted)]">
                  <span className="hidden sm:inline">Workspace / </span>
                  <strong className="text-[13px] font-semibold text-[var(--fg-primary)] sm:text-[12px]">
                    {breadcrumbLabel}
                  </strong>
                </span>

                <div className="flex-1" />

                <button
                  type="button"
                  onClick={() => setCommandOpen(true)}
                  className="hidden h-9 cursor-pointer items-center gap-2 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 text-[12px] text-[var(--fg-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)] sm:inline-flex"
                >
                  <Search className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Search</span>
                  <kbd
                    aria-hidden="true"
                    className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--fg-muted)]"
                  >
                    ⌘K
                  </kbd>
                </button>

                <ModeToggle />

                <button
                  type="button"
                  onClick={() => setQuickCreateOpen(true)}
                  aria-label="Add task"
                  className="inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] bg-[var(--accent-primary)] px-3 text-[12px] font-medium text-white transition-opacity hover:opacity-90 sm:min-h-[36px] sm:min-w-0"
                >
                  <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">Add task</span>
                </button>

                <div
                  aria-label="Workspace profile"
                  className="grid size-[30px] shrink-0 place-items-center rounded-full bg-[var(--raw-avatar-bg)] text-[11px] font-semibold text-[var(--fg-primary)]"
                >
                  VK
                </div>
              </header>

              {/* Main Content Body */}
              <main
                ref={mainRef}
                id="karya-main"
                aria-hidden={pushed}
                tabIndex={-1}
                className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-7 sm:px-10 sm:py-8"
              >
                {mode === "agentic" ? (
                  <div className="flex min-h-[calc(100dvh-160px)] flex-1 flex-col">
                    <LazyConversationWorkspace
                      initialPrompt={pendingPrompt}
                      onInitialPromptConsumed={() => setPendingPrompt(null)}
                    />
                  </div>
                ) : mode === "split" ? (
                  <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start">
                    <div className="min-w-0">{children}</div>
                    <div className="flex min-h-[520px] flex-col xl:sticky xl:top-4 xl:h-[calc(100dvh-160px)]">
                      <LazyConversationWorkspace
                        initialPrompt={pendingPrompt}
                        onInitialPromptConsumed={() => setPendingPrompt(null)}
                      />
                    </div>
                  </div>
                ) : (
                  children
                )}
              </main>
            </div>

            {/* Floating Ask Karya Pill */}
            {mode === "traditional" && (
              <button
                type="button"
                onClick={() => setAssistantOpen(true)}
                aria-label="Ask Karya"
                className="fixed right-7 bottom-6 z-20 inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full bg-[var(--accent-primary)] px-4 py-2.5 text-[13px] font-medium text-white shadow-[var(--elev-2)] transition-transform duration-150 hover:-translate-y-0.5 md:absolute"
              >
                <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Ask Karya</span>
              </button>
            )}
          </div>
        </div>

        {/* Preserved Modals & Assistant */}
        <FloatingAssistant
          open={assistantOpen}
          onOpenChange={setAssistantOpen}
          pendingPrompt={pendingPrompt}
          onPendingPromptConsumed={() => setPendingPrompt(null)}
          hideTrigger
        />

        {commandOpen ? (
          <LazyExpandableCommandBar
            open={commandOpen}
            onOpenChange={setCommandOpen}
            onDelegateToAssistant={handleDelegateFromCommandBar}
          />
        ) : null}

        {quickCreateOpen ? (
          <LazyQuickCreateDialog open={quickCreateOpen} onOpenChange={setQuickCreateOpen} />
        ) : null}
      </div>
    </ConversationSessionProvider>
  );
}
