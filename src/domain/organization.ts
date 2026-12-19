import type { OwnerId, TaskId } from "./ids";

export const PASTEL_COLOR_TOKENS = [
  "coral",
  "cyan",
  "yellow",
  "peach",
  "lavender",
  "green",
] as const;

export type PastelColorToken = (typeof PASTEL_COLOR_TOKENS)[number];

export const MAX_LIST_NAME_LENGTH = 80;
export const MAX_LIST_ID_LENGTH = 128;
export const MAX_TAG_NAME_LENGTH = 60;
export const MAX_STICKY_NOTE_TITLE_LENGTH = 120;
export const MAX_STICKY_NOTE_CONTENT_LENGTH = 5000;

export interface TaskListEntity {
  readonly id: string;
  readonly ownerId: OwnerId;
  readonly name: string;
  readonly color: PastelColorToken;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TagEntity {
  readonly id: string;
  readonly ownerId: OwnerId;
  readonly name: string;
  readonly color: PastelColorToken;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TaskTagLink {
  readonly ownerId: OwnerId;
  readonly taskId: TaskId;
  readonly tagId: string;
  readonly createdAt: string;
}

export interface StickyNoteEntity {
  readonly id: string;
  readonly ownerId: OwnerId;
  readonly title: string;
  readonly content: string;
  readonly color: PastelColorToken;
  readonly sortOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TaskCountsSummary {
  readonly today: number;
  readonly upcoming: number;
  readonly inbox: number;
  readonly tasks: number;
  readonly completed: number;
  readonly trash: number;
  readonly byList: Readonly<Record<string, number>>;
}

/**
 * Generates a URL-safe list slug matching `tasks.project_id` compatibility rules.
 */
export function normalizeListSlug(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._:-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_LIST_ID_LENGTH);
  return slug.length > 0 ? slug : "list";
}
