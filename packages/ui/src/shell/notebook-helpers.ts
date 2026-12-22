import { toast } from "sonner";
import type { Cell, NotebookDocument } from "../ports";
import type { NewCellKind } from "../views/NotebookView";

/** The pages of the shell. */
export type ActiveRoute =
  | "notebook"
  | "runtimes"
  | "secrets"
  | "doctor"
  | "git"
  | "settings"
  | "onboarding"
  | "welcome";

export const basename = (path: string) => path.split("/").filter(Boolean).pop() ?? "";

/** Shows a failed request as an error toast. */
export const guard = (task: Promise<unknown>) => task.catch((err) => toast.error(String(err)));

export function newCell(kind: NewCellKind): Cell {
  const id = crypto.randomUUID();
  if (kind === "markdown") return { kind, id, source: "" };
  return {
    kind: "code",
    id,
    language: kind,
    source: "",
    execution_count: null,
  };
}

/** The `#`, `##` and `###` headings of a note (Markdown cells hold no fenced blocks, so no code to skip). */
export function markdownHeadings(source: string): { label: string; level: 1 | 2 | 3 }[] {
  return source.split("\n").flatMap((line) => {
    const m = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    return m ? [{ label: m[2], level: m[1].length as 1 | 2 | 3 }] : [];
  });
}

/** The distinct languages of a notebook's code cells, in order of first use. */
export const docLanguages = (doc: NotebookDocument | null | undefined): string[] => [
  ...new Set(doc?.cells.flatMap((c) => (c.kind === "code" ? [c.language] : [])) ?? []),
];

export interface OutlineItem {
  id: string;
  label: string;
  level?: 1 | 2 | 3;
}

/** The Inspector's outline: code cells numbered like their editors (which skip the notes), and note headings. */
export function outlineItems(
  doc: NotebookDocument | null,
  cellLabel: (n: number, language: string) => string,
): OutlineItem[] {
  let codeCount = 0;
  return (
    doc?.cells.flatMap((c) =>
      c.kind === "code"
        ? [{ id: c.id, label: cellLabel(++codeCount, c.language.toUpperCase()) }]
        : markdownHeadings(c.source).map((h, n) => ({ ...h, id: `${c.id}:${n}` })),
    ) ?? []
  );
}
