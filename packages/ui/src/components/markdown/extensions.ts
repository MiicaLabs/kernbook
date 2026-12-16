import type { AnyExtension } from "@tiptap/core";
import { Markdown } from "@tiptap/markdown";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";
import { translate, type Translate } from "../../i18n";
import { Callout } from "./callout";
import { isSafeHref } from "./sanitize";
import { SlashCommand, type SlashCommandOptions } from "./slash-command";

/** Every node and mark here has a plain Markdown form, so `getMarkdown()` never emits HTML or JSON. */
const english: Translate = (key, params) => translate("en", key, params);

/** `getTranslate` is read lazily so the placeholder and the slash menu follow the app language. */
export const createExtensions = (
  getInsertCodeCell: SlashCommandOptions["getInsertCodeCell"],
  getTranslate: () => Translate = () => english,
): AnyExtension[] => [
  StarterKit.configure({
    // Underline has no Markdown syntax and would serialize as raw HTML.
    underline: false,
    link: { openOnClick: false, autolink: false, isAllowedUri: (url) => isSafeHref(url) },
  }),
  Markdown,
  TaskList,
  TaskItem.configure({ nested: true }),
  Table,
  TableRow,
  TableHeader,
  TableCell,
  Callout,
  Placeholder.configure({ placeholder: () => getTranslate()("editor.placeholder") }),
  SlashCommand.configure({ getInsertCodeCell, getTranslate }),
];
