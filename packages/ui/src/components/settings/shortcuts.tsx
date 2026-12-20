import { Keyboard } from "lucide-react";
import { useI18n, type TranslationKey } from "../../i18n";
import { isLinux } from "../../lib/platform";
import { SHORTCUTS, type ShortcutId } from "../../lib/shortcuts";
import { Kbd } from "../../primitives/kbd";
import { Table, TableBody, TableCell, TableHead, TableRow } from "../../primitives/table";
import { type SettingsItem, type SettingsSection } from "./kit";

/** The keys of an app shortcut as separate caps: ["⇧", "⌘", "S"] on macOS, ["Ctrl", "Shift", "S"] on Linux. */
export function shortcutKeys(id: ShortcutId): string[] {
  const def: { key: string; shift?: boolean } = SHORTCUTS[id];
  const key = def.key.toUpperCase();
  return isLinux() ? ["Ctrl", ...(def.shift ? ["Shift"] : []), key] : [...(def.shift ? ["⇧"] : []), "⌘", key];
}

/** The caps of a chord built from the primary modifier and optional extras, in the order of the OS convention. */
const chord = (key: string, opts: { shift?: boolean; alt?: boolean; mod?: boolean } = {}): string[] =>
  isLinux()
    ? [...(opts.mod ? ["Ctrl"] : []), ...(opts.alt ? ["Alt"] : []), ...(opts.shift ? ["Shift"] : []), key]
    : [...(opts.alt ? ["⌥"] : []), ...(opts.shift ? ["⇧"] : []), ...(opts.mod ? ["⌘"] : []), key];

interface Row {
  label: TranslationKey;
  keys: () => string[];
}

const CATEGORIES: { id: string; title: TranslationKey; rows: Row[]; note?: TranslationKey }[] = [
  {
    id: "navigation",
    title: "shortcuts.navigation",
    rows: [
      { label: "shortcuts.palette", keys: () => shortcutKeys("palette") },
      { label: "shortcuts.secrets", keys: () => shortcutKeys("secrets") },
      { label: "shortcuts.settings", keys: () => shortcutKeys("settings") },
      { label: "shortcuts.theme", keys: () => shortcutKeys("theme") },
    ],
  },
  {
    id: "editing",
    title: "shortcuts.editing",
    rows: [
      { label: "shortcuts.save", keys: () => shortcutKeys("save") },
      { label: "shortcuts.saveAs", keys: () => shortcutKeys("saveAs") },
      { label: "shortcuts.newNotebook", keys: () => shortcutKeys("newNotebook") },
      { label: "shortcuts.openNotebook", keys: () => shortcutKeys("openNotebook") },
      { label: "shortcuts.find", keys: () => shortcutKeys("find") },
      { label: "shortcuts.replace", keys: () => shortcutKeys("replace") },
      { label: "shortcuts.moveCell", keys: () => chord("↑/↓", { alt: true }) },
      { label: "shortcuts.link", keys: () => chord("K", { mod: true }) },
    ],
  },
  {
    id: "execution",
    title: "shortcuts.execution",
    rows: [
      { label: "shortcuts.run", keys: () => chord(isLinux() ? "Enter" : "↵", { shift: true }) },
      { label: "shortcuts.runAlt", keys: () => chord(isLinux() ? "Enter" : "↵", { mod: true }) },
      { label: "shortcuts.interrupt", keys: () => shortcutKeys("interrupt") },
    ],
  },
  { id: "background", title: "shortcuts.background", rows: [], note: "shortcuts.backgroundNote" },
];

function ShortcutTable({ category }: { category: (typeof CATEGORIES)[number] }) {
  const { t } = useI18n();
  return category.rows.length === 0 ? (
    <p className="text-[13px] text-on-surface-variant">{category.note && t(category.note)}</p>
  ) : (
    <Table className="border-separate border-spacing-0 overflow-hidden rounded-xl border border-divider bg-surface-inset text-[13px]">
      <TableBody>
        {category.rows.map((row) => (
          <TableRow key={row.label} className="border-0 hover:bg-transparent [&:not(:first-child)>*]:border-t [&>*]:border-divider">
            <TableHead scope="row" className="h-auto px-3.5 py-2.5 font-normal whitespace-normal text-on-surface">{t(row.label)}</TableHead>
            <TableCell className="px-3.5 py-2.5 text-right">
              <span className="inline-flex gap-1">
                {row.keys().map((cap, i) => (
                  <Kbd key={i}>{cap}</Kbd>
                ))}
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const items: SettingsItem[] = CATEGORIES.map((category) => ({
  id: `shortcuts-${category.id}`,
  title: category.title,
  description: category.id === "navigation" ? "shortcuts.desc" : undefined,
  keywords: [...category.rows.map((r) => r.label), ...(category.note ? [category.note] : [])],
  control: <ShortcutTable category={category} />,
}));

export const shortcutsSection: SettingsSection = {
  id: "shortcuts",
  label: "settings.section.shortcuts",
  icon: Keyboard,
  items,
};
