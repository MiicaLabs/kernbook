import { useState } from "react";
import { CodeCell, type CellLanguage } from "../components/CodeCell";
import { MarkdownCell } from "../components/MarkdownCell";
import type { CachedCellOutput, NotebookDocument } from "../ports";

/** What the insert bar can add: a code cell in a language, or a Markdown note. */
export type NewCellKind = CellLanguage | "markdown";

const toLanguage = (l: string): CellLanguage =>
  l.startsWith("python") ? "python" : l === "sql" ? "sql" : "rust";

function InsertRow({
  indent,
  onInsert,
}: {
  indent: boolean;
  onInsert: (kind: NewCellKind) => void;
}) {
  const button =
    "px-2.5 py-0.5 rounded-full bg-surface-panel border border-divider text-on-surface-variant hover:text-primary hover:border-outline text-[11px] font-medium transition-colors";
  return (
    <div
      className={`${indent ? "pl-10" : ""} group flex items-center gap-3 py-0.5 select-none`}
      aria-label="Insert cell"
    >
      <div className="flex-1 h-px border-t border-divider opacity-40 group-hover:opacity-100 transition-opacity" />
      <div className="inline-flex items-center gap-1.5 opacity-60 group-hover:opacity-100 transition-opacity">
        <button type="button" onClick={() => onInsert("rust")} className={button}>
          + Code
        </button>
        <button type="button" onClick={() => onInsert("markdown")} className={button}>
          + Notes
        </button>
        <button type="button" onClick={() => onInsert("sql")} className={button}>
          + SQL
        </button>
      </div>
      <div className="flex-1 h-px border-t border-divider opacity-40 group-hover:opacity-100 transition-opacity" />
    </div>
  );
}

export function NotebookView({
  trusted,
  doc,
  cachedOutputs,
  showCounters,
  fullWidth,
  onUpdateCell,
  onInsertCell,
  onDeleteCell,
  onRunEnd,
  registerRun,
}: {
  trusted: boolean;
  doc: NotebookDocument;
  /** Runs cached for the cells of `doc`, by cell id. */
  cachedOutputs: Record<string, CachedCellOutput>;
  showCounters: boolean;
  fullWidth: boolean;
  onUpdateCell: (id: string, patch: { source?: string; language?: string }) => void;
  /** Inserts after `afterIndex` (-1 for the top) and returns the new cell id. */
  onInsertCell: (afterIndex: number, kind: NewCellKind) => string;
  onDeleteCell: (id: string) => void;
  onRunEnd: (ok: boolean) => void;
  registerRun: (id: string, run: (() => Promise<boolean>) | null) => void;
}) {
  const [focusedId, setFocusedId] = useState("");
  // The note just added opens in edit mode.
  const [newNoteId, setNewNoteId] = useState("");
  const insert = (afterIndex: number, kind: NewCellKind) =>
    setNewNoteId(onInsertCell(afterIndex, kind));
  let codeIndex = 0;

  return (
    <div
      className="mx-auto flex flex-col gap-4"
      style={{ maxWidth: fullWidth ? "100%" : 860 }}
    >
      <InsertRow indent={showCounters} onInsert={(kind) => insert(-1, kind)} />

      {doc.cells.map((cell, idx) => (
        <div key={cell.id} className="flex flex-col gap-3">
          {cell.kind === "markdown" ? (
            <MarkdownCell
              source={cell.source}
              startEditing={newNoteId === cell.id}
              onChange={(source) => onUpdateCell(cell.id, { source })}
              onDelete={() => onDeleteCell(cell.id)}
            />
          ) : (
            <CodeCell
              index={++codeIndex}
              notebookPath={doc.path}
              cellIndex={idx}
              cached={cachedOutputs[cell.id]}
              cell={{ id: cell.id, language: toLanguage(cell.language), code: cell.source }}
              focused={focusedId === cell.id}
              trusted={trusted}
              showCounter={showCounters}
              onFocus={() => setFocusedId(cell.id)}
              onRunEnd={onRunEnd}
              registerRun={registerRun}
              onChangeCode={(source) => onUpdateCell(cell.id, { source })}
              onChangeLanguage={(language) => onUpdateCell(cell.id, { language })}
              onDelete={() => onDeleteCell(cell.id)}
            />
          )}
          <InsertRow indent={showCounters} onInsert={(kind) => insert(idx, kind)} />
        </div>
      ))}
    </div>
  );
}
