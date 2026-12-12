/**
 * The app-wide ⌘ shortcuts: the key handler and every on-screen hint read this one table.
 * `shift` is set for letters, which must match exactly. Punctuation leaves it out: on a French
 * Mac layout "." is typed with ⇧, so ⌘. arrives as ⇧⌘; and still has to match.
 */
export const SHORTCUTS = {
  palette: { key: "p", shift: false },
  secrets: { key: "k", shift: false },
  settings: { key: "," },
  theme: { key: "l", shift: true },
  save: { key: "s", shift: false },
  saveAs: { key: "s", shift: true },
  newNotebook: { key: "n", shift: false },
  openNotebook: { key: "o", shift: false },
  interrupt: { key: "." },
} as const satisfies Record<string, { key: string; shift?: boolean }>;

export type ShortcutId = keyof typeof SHORTCUTS;

const IDS = Object.keys(SHORTCUTS) as ShortcutId[];

/** The shortcut a keydown triggers, or undefined. Only a plain ⌘ chord counts: ⌃ and ⌥ combinations are left alone. */
export function shortcutOf(e: KeyboardEvent): ShortcutId | undefined {
  if (!e.metaKey || e.ctrlKey || e.altKey) return undefined;
  const key = e.key.toLowerCase();
  return IDS.find((id) => {
    const def: { key: string; shift?: boolean } = SHORTCUTS[id];
    return def.key === key && (def.shift === undefined || def.shift === e.shiftKey);
  });
}

/** macOS order: ⇧ before ⌘, e.g. "⇧⌘S". */
export function shortcutLabel(id: ShortcutId): string {
  const def: { key: string; shift?: boolean } = SHORTCUTS[id];
  return `${def.shift ? "⇧" : ""}⌘${def.key.toUpperCase()}`;
}
