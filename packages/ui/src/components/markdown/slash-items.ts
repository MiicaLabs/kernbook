import type { Editor, Range } from "@tiptap/core";
import type { TranslationKey, TranslationParams, Translate } from "../../i18n";

export type CodeCellLanguage = "sql" | "python" | "rust" | "ts" | "js" | "go";

export interface SlashItem {
  id: string;
  label: TranslationKey;
  hint: TranslationKey;
  /** Values for `{param}` placeholders of the label and hint. */
  params?: TranslationParams;
  /** Extra words the filter matches, besides the translated label. */
  keywords: string[];
  /** Replaces the typed `/query` with the block. */
  run: (editor: Editor, range: Range, insertCodeCell?: (language: CodeCellLanguage) => void) => void;
}

const chain = (editor: Editor, range: Range) => editor.chain().focus().deleteRange(range);

const codeCell = (id: CodeCellLanguage, lang: string): SlashItem => ({
  id: `${id}-cell`,
  label: "slash.codeCell",
  hint: "slash.codeCell.hint",
  params: { lang },
  keywords: ["code", "cell", "run", id],
  run: (editor, range, insertCodeCell) => {
    chain(editor, range).run();
    insertCodeCell?.(id);
  },
});

export const CODE_CELL_ITEMS = [
  codeCell("sql", "SQL"),
  codeCell("python", "Python"),
  codeCell("rust", "Rust"),
  codeCell("ts", "TypeScript"),
  codeCell("js", "JavaScript"),
  codeCell("go", "Go"),
];

export const SLASH_ITEMS: SlashItem[] = [
  { id: "heading-1", label: "slash.h1", hint: "slash.h1.hint", keywords: ["h1", "title"], run: (e, r) => chain(e, r).setNode("heading", { level: 1 }).run() },
  { id: "heading-2", label: "slash.h2", hint: "slash.h2.hint", keywords: ["h2", "subtitle"], run: (e, r) => chain(e, r).setNode("heading", { level: 2 }).run() },
  { id: "heading-3", label: "slash.h3", hint: "slash.h3.hint", keywords: ["h3"], run: (e, r) => chain(e, r).setNode("heading", { level: 3 }).run() },
  { id: "bullet-list", label: "slash.bullet", hint: "slash.bullet.hint", keywords: ["ul", "unordered"], run: (e, r) => chain(e, r).toggleBulletList().run() },
  { id: "numbered-list", label: "slash.numbered", hint: "slash.numbered.hint", keywords: ["ol", "ordered"], run: (e, r) => chain(e, r).toggleOrderedList().run() },
  { id: "todo-list", label: "slash.todo", hint: "slash.todo.hint", keywords: ["task", "checkbox", "check"], run: (e, r) => chain(e, r).toggleTaskList().run() },
  { id: "quote", label: "slash.quote", hint: "slash.quote.hint", keywords: ["blockquote", "cite"], run: (e, r) => chain(e, r).toggleBlockquote().run() },
  { id: "callout", label: "slash.callout", hint: "slash.callout.hint", keywords: ["note", "tip", "warning", "alert", "admonition"], run: (e, r) => chain(e, r).setCallout("NOTE").run() },
  { id: "divider", label: "slash.divider", hint: "slash.divider.hint", keywords: ["hr", "rule", "line", "separator"], run: (e, r) => chain(e, r).setHorizontalRule().run() },
  { id: "table", label: "slash.table", hint: "slash.table.hint", keywords: ["grid", "gfm"], run: (e, r) => chain(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
  { id: "code-snippet", label: "slash.code", hint: "slash.code.hint", keywords: ["code", "fence", "pre", "snippet"], run: (e, r) => chain(e, r).setCodeBlock().run() },
];

/** Characters of `query` appear in order in `text`. */
const isSubsequence = (query: string, text: string) => {
  let at = 0;
  for (const ch of text) if (ch === query[at] && ++at === query.length) return true;
  return query.length === 0;
};

/** The text of an item in the current language. */
export const slashLabel = (item: SlashItem, t: Translate) => t(item.label, item.params);
export const slashHint = (item: SlashItem, t: Translate) => t(item.hint, item.params);

/** Items matching `query`, label prefixes first, then substrings, then looser subsequence matches. */
export function filterSlashItems(items: SlashItem[], query: string, t: Translate): SlashItem[] {
  const q = query.trim().toLowerCase();
  const rank = (item: SlashItem) => {
    const label = slashLabel(item, t).toLowerCase();
    if (label.startsWith(q)) return 0;
    if (label.includes(q) || item.keywords.some((k) => k.startsWith(q))) return 1;
    return isSubsequence(q, `${label} ${item.keywords.join(" ")}`) ? 2 : 3;
  };
  return items
    .map((item) => ({ item, score: rank(item) }))
    .filter(({ score }) => score < 3)
    .sort((a, b) => a.score - b.score)
    .map(({ item }) => item);
}
