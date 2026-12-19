import type { CellLanguage } from "../CodeCell";

/** The five v1 runtimes, in the order onboarding shows them. */
export const RUNTIMES: { language: CellLanguage; label: string }[] = [
  { language: "rust", label: "rust" },
  { language: "python", label: "python" },
  { language: "sql", label: "sql" },
  { language: "ts", label: "ts" },
  { language: "go", label: "go" },
];
