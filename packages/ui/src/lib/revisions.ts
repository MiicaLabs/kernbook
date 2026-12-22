import type { TranslationKey } from "../i18n";
import type { ChangeSummary, Revision } from "../ports";

const EMPTY: ChangeSummary = {
  first: false,
  cellsAdded: 0,
  cellsRemoved: 0,
  cellsEdited: 0,
  packages: false,
  kernel: false,
  other: false,
};

/** The change stored with a revision; a value that cannot be read counts as no change. */
export function parseChange(json: string): ChangeSummary {
  try {
    const raw: unknown = JSON.parse(json);
    if (typeof raw !== "object" || raw === null) return EMPTY;
    const read = raw as Record<string, unknown>;
    const count = (key: string) => (typeof read[key] === "number" && read[key] > 0 ? Math.floor(read[key]) : 0);
    const flag = (key: string) => read[key] === true;
    return {
      first: flag("first"),
      cellsAdded: count("cellsAdded"),
      cellsRemoved: count("cellsRemoved"),
      cellsEdited: count("cellsEdited"),
      packages: flag("packages"),
      kernel: flag("kernel"),
      other: flag("other"),
    };
  } catch {
    return EMPTY;
  }
}

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

/** What a revision changed, as short phrases the user can read: "Edited 2 cells · Packages changed". */
export function describeChange(change: ChangeSummary, t: Translate): string {
  if (change.first) return t("revisions.change.first");
  const count = (n: number, one: TranslationKey, many: TranslationKey) => t(n === 1 ? one : many, { n });
  const parts = [
    change.cellsEdited > 0 && count(change.cellsEdited, "revisions.change.edited.one", "revisions.change.edited.many"),
    change.cellsAdded > 0 && count(change.cellsAdded, "revisions.change.added.one", "revisions.change.added.many"),
    change.cellsRemoved > 0 && count(change.cellsRemoved, "revisions.change.removed.one", "revisions.change.removed.many"),
    change.packages && t("revisions.change.packages"),
    change.kernel && t("revisions.change.kernel"),
  ].filter((part): part is string => typeof part === "string");
  if (parts.length === 0) return t(change.other ? "revisions.change.other" : "revisions.change.none");
  return parts.join(" · ");
}

/** The name of a revision: the one the user gave, or its change in words. */
export const revisionLabel = (revision: Revision, t: Translate): string =>
  revision.title ?? describeChange(parseChange(revision.change), t);

export interface TreeEntry {
  revision: Revision;
  /** 0 for the line the notebook is on now; a branch is indented one step per fork. */
  depth: number;
  /** The newest revision, the one the file holds. */
  head: boolean;
}

/** Deepest indentation shown; a longer chain of forks stays at this level. */
export const MAX_TREE_DEPTH = 3;

/**
 * Orders the revisions newest first and gives each its depth. The line that leads to the newest revision
 * stays at depth 0; a revision that grew from an older one (after a restore) opens a branch, one step in.
 */
export function revisionTree(revisions: Revision[]): TreeEntry[] {
  const byId = new Map(revisions.map((r) => [r.id, r]));
  const ordered = [...revisions].sort((a, b) => b.id - a.id);
  const main = new Set<number>();
  for (let at: Revision | undefined = ordered[0]; at; at = at.parentId === null ? undefined : byId.get(at.parentId)) {
    if (main.has(at.id)) break;
    main.add(at.id);
  }
  const depth = new Map<number, number>();
  const forks = new Map<number, number>();
  // Oldest first, so a parent is placed before its children.
  for (const revision of [...ordered].reverse()) {
    const parent = revision.parentId === null ? undefined : byId.get(revision.parentId);
    let level = 0;
    if (!main.has(revision.id) && parent) {
      const siblings = forks.get(parent.id) ?? 0;
      level = main.has(parent.id) ? 1 : (depth.get(parent.id) ?? 0) + (siblings > 0 ? 1 : 0);
      forks.set(parent.id, siblings + 1);
    }
    depth.set(revision.id, Math.min(level, MAX_TREE_DEPTH));
  }
  return ordered.map((revision, index) => ({ revision, depth: depth.get(revision.id) ?? 0, head: index === 0 }));
}

/** The revision a revision is compared with by default: the one it grew from, else the one just before it. */
export function defaultBase(revisions: Revision[], revision: Revision): Revision | undefined {
  const byId = new Map(revisions.map((r) => [r.id, r]));
  if (revision.parentId !== null && byId.has(revision.parentId)) return byId.get(revision.parentId);
  return [...revisions].filter((r) => r.id < revision.id).sort((a, b) => b.id - a.id)[0];
}

export const shortOid = (oid: string): string => oid.slice(0, 7);

/** Whether a revision matches the search: its name, its words, its source or its commit. */
export function matchesSearch(revision: Revision, label: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === "") return true;
  return [label, revision.source, revision.gitCommitOid ?? "", String(revision.id)].some((s) => s.toLowerCase().includes(q));
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86400],
  ["month", 30 * 86400],
  ["week", 7 * 86400],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

/** "5 minutes ago", "yesterday", in the interface language; under a minute reads as "now". */
export function relativeTime(seconds: number, locale: string, now = Date.now() / 1000): string {
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const delta = seconds - now;
  for (const [unit, size] of UNITS) {
    if (Math.abs(delta) >= size) return format.format(Math.round(delta / size), unit);
  }
  return format.format(0, "second");
}

/** The full date and time, for a tooltip next to a relative time. */
export const fullDate = (seconds: number, locale: string): string =>
  new Date(seconds * 1000).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
