import { hasModKey, isLinux } from "./platform";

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
  find: { key: "f", shift: false },
  replace: { key: "h", shift: true },
} as const satisfies Record<string, { key: string; shift?: boolean }>;

export type ShortcutId = keyof typeof SHORTCUTS;

const IDS = Object.keys(SHORTCUTS) as ShortcutId[];

/** The shortcut a keydown triggers, or undefined. Only a plain primary-modifier chord counts (⌘ on macOS, Ctrl on Linux): other modifiers are left alone. */
export function shortcutOf(e: KeyboardEvent): ShortcutId | undefined {
  const linux = isLinux();
  if (!hasModKey(e) || (linux ? e.metaKey : e.ctrlKey) || e.altKey) return undefined;
  const key = e.key.toLowerCase();
  return IDS.find((id) => {
    const def: { key: string; shift?: boolean } = SHORTCUTS[id];
    return def.key === key && (def.shift === undefined || def.shift === e.shiftKey);
  });
}

/** "⇧⌘S" on macOS (⇧ before ⌘), "Ctrl+Shift+S" on Linux. */
export function shortcutLabel(id: ShortcutId): string {
  const def: { key: string; shift?: boolean } = SHORTCUTS[id];
  const key = def.key.toUpperCase();
  if (isLinux()) return `Ctrl+${def.shift ? "Shift+" : ""}${key}`;
  return `${def.shift ? "⇧" : ""}⌘${key}`;
}
