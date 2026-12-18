/**
 * Temporary presentation state and backend-ready interfaces for Lists, Tags, and Sticky Wall.
 *
 * GOVERNANCE NOTE (Section 4 — Persistence & Backend Boundary):
 * Durable server-side persistence for Lists, Tags, and Sticky Wall is pending separate
 * backend/migration approval. Per PO directive, localStorage is NOT used as a substitute
 * for durable persistence; this module provides typed, backend-ready contracts and
 * in-memory presentation state only.
 */

export type PastelToken = "coral" | "cyan" | "yellow" | "peach" | "lavender" | "green";

export interface KaryaListPresentation {
  readonly id: string;
  readonly name: string;
  readonly color: PastelToken;
  readonly swatchHex: string;
  readonly pillBg: string;
  readonly pillFg: string;
  readonly sampleCount: number;
  readonly href: string;
}

export interface KaryaTagPresentation {
  readonly id: string;
  readonly name: string;
  readonly color: PastelToken;
  readonly bgHex: string;
  readonly fgHex: string;
}

export interface StickyNotePresentation {
  readonly id: string;
  readonly title: string;
  readonly content: string;
  readonly color: PastelToken;
  readonly bgHex: string;
  readonly fgHex: string;
  readonly updatedLabel: string;
}

/** Backend-ready repository contracts (pending P1 server API & migration approval). */
export interface ListRepositoryPort {
  listAll(): Promise<readonly KaryaListPresentation[]>;
  create(input: {
    readonly name: string;
    readonly color: PastelToken;
  }): Promise<KaryaListPresentation>;
}

export interface TagRepositoryPort {
  listAll(): Promise<readonly KaryaTagPresentation[]>;
  create(input: {
    readonly name: string;
    readonly color: PastelToken;
  }): Promise<KaryaTagPresentation>;
}

export interface StickyNoteRepositoryPort {
  listAll(): Promise<readonly StickyNotePresentation[]>;
  create(input: {
    readonly title: string;
    readonly content: string;
    readonly color: PastelToken;
  }): Promise<StickyNotePresentation>;
  remove(id: string): Promise<void>;
}

export const LIST_COLOR_SWATCHES: readonly {
  readonly id: PastelToken;
  readonly label: string;
  readonly swatchHex: string;
  readonly pillBg: string;
  readonly pillFg: string;
}[] = [
  {
    id: "coral",
    label: "Coral",
    swatchHex: "var(--pastel-coral-swatch)",
    pillBg: "var(--pastel-coral-bg)",
    pillFg: "var(--pastel-coral-fg)",
  },
  {
    id: "cyan",
    label: "Cyan",
    swatchHex: "var(--pastel-cyan-swatch)",
    pillBg: "var(--pastel-cyan-bg)",
    pillFg: "var(--pastel-cyan-fg)",
  },
  {
    id: "yellow",
    label: "Yellow",
    swatchHex: "var(--pastel-yellow-swatch)",
    pillBg: "var(--pastel-yellow-bg)",
    pillFg: "var(--pastel-yellow-fg)",
  },
  {
    id: "peach",
    label: "Peach",
    swatchHex: "var(--pastel-peach-swatch)",
    pillBg: "var(--pastel-peach-bg)",
    pillFg: "var(--pastel-peach-fg)",
  },
  {
    id: "lavender",
    label: "Lavender",
    swatchHex: "var(--pastel-lavender-swatch)",
    pillBg: "var(--pastel-lavender-bg)",
    pillFg: "var(--pastel-lavender-fg)",
  },
  {
    id: "green",
    label: "Green",
    swatchHex: "var(--pastel-green-check)",
    pillBg: "var(--pastel-green-bg)",
    pillFg: "var(--pastel-green-fg)",
  },
];

export const SEEDED_V2_LISTS: readonly KaryaListPresentation[] = [
  {
    id: "personal",
    name: "Personal",
    color: "coral",
    swatchHex: "var(--pastel-coral-swatch)",
    pillBg: "var(--pastel-coral-bg)",
    pillFg: "var(--pastel-coral-fg)",
    sampleCount: 3,
    href: "/lists/personal",
  },
  {
    id: "work",
    name: "Work",
    color: "cyan",
    swatchHex: "var(--pastel-cyan-swatch)",
    pillBg: "var(--pastel-cyan-bg)",
    pillFg: "var(--pastel-cyan-fg)",
    sampleCount: 6,
    href: "/lists/work",
  },
  {
    id: "ideas",
    name: "Ideas",
    color: "yellow",
    swatchHex: "var(--pastel-yellow-swatch)",
    pillBg: "var(--pastel-yellow-bg)",
    pillFg: "var(--pastel-yellow-fg)",
    sampleCount: 3,
    href: "/lists/ideas",
  },
];

export const SEEDED_V2_TAGS: readonly KaryaTagPresentation[] = [
  {
    id: "tag-1",
    name: "Tag 1",
    color: "cyan",
    bgHex: "var(--pastel-cyan-bg)",
    fgHex: "var(--pastel-cyan-fg)",
  },
  {
    id: "tag-2",
    name: "Tag 2",
    color: "coral",
    bgHex: "var(--pastel-coral-bg)",
    fgHex: "var(--pastel-coral-fg)",
  },
];

export const SEEDED_STICKY_NOTES: readonly StickyNotePresentation[] = [
  {
    id: "note-1",
    title: "Social Media",
    content: "- Plan social content\n- Build content calendar\n- Plan promotion and distribution",
    color: "yellow",
    bgHex: "var(--pastel-yellow-bg)",
    fgHex: "var(--pastel-yellow-fg)",
    updatedLabel: "Just now",
  },
  {
    id: "note-2",
    title: "Content Strategy",
    content:
      "Would need time to get insights (goals, personas, budget, audits), then focus on assembling the team and tooling.",
    color: "cyan",
    bgHex: "var(--pastel-cyan-bg)",
    fgHex: "var(--pastel-cyan-fg)",
    updatedLabel: "Today",
  },
  {
    id: "note-3",
    title: "Email A/B Tests",
    content: "- Subject lines\n- Sender\n- CTA\n- Sending times",
    color: "coral",
    bgHex: "var(--pastel-coral-bg)",
    fgHex: "var(--pastel-coral-fg)",
    updatedLabel: "Today",
  },
  {
    id: "note-4",
    title: "Banner Ads",
    content:
      "Notes from the workshop:\n- Sizing matters\n- Choose distinctive imagery\n- Landing page must match the display ad",
    color: "peach",
    bgHex: "var(--pastel-peach-bg)",
    fgHex: "var(--pastel-peach-fg)",
    updatedLabel: "Yesterday",
  },
  {
    id: "note-5",
    title: "Inspiration",
    content: "A good idea can start anywhere. Turn any note into an actionable task.",
    color: "lavender",
    bgHex: "var(--pastel-lavender-bg)",
    fgHex: "var(--pastel-lavender-fg)",
    updatedLabel: "This week",
  },
];
