import type { TranslationKey } from "../../i18n";
import type { CodeLanguage } from "../../ports";

export type CellLanguage = CodeLanguage;

export interface CellModel {
  id: string;
  language: CellLanguage;
  code: string;
}

/** The kernel that runs a language; TypeScript and JavaScript share the one Deno kernel. */
export const kernelNameFor = (language: CellLanguage) =>
  language === "python" ? "python3" : language === "ts" || language === "js" ? "deno" : language === "go" ? "gonb" : language;

export const LANGUAGE_META: Record<CellLanguage, { label: string; pillClass: string }> = {
  rust: {
    label: "Rust",
    pillClass: "bg-terracotta-container text-on-terracotta-container",
  },
  python: {
    label: "Python",
    pillClass: "bg-primary-container text-on-primary-container",
  },
  sql: {
    label: "SQL",
    pillClass: "bg-sky-container text-on-sky-container",
  },
  ts: {
    label: "TypeScript",
    pillClass: "bg-sky-container text-on-sky-container",
  },
  js: {
    label: "JavaScript",
    pillClass: "bg-amber-container text-on-amber-container",
  },
  go: {
    label: "Go",
    pillClass: "bg-emerald-container text-on-emerald-container",
  },
};

/** The language menu's entries, in menu order. */
export const LANGUAGE_MENU: Record<CellLanguage, TranslationKey> = {
  rust: "cell.langRust",
  python: "cell.langPython",
  sql: "cell.langSql",
  ts: "cell.langTs",
  js: "cell.langJs",
  go: "cell.langGo",
};
