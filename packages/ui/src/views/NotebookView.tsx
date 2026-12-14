import { useState } from "react";
import { CodeCell, type CellLanguage } from "../components/CodeCell";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { MarkdownCell } from "../components/MarkdownCell";
import { Button } from "../primitives/button";
import type { CachedCellOutput, MissingRuntime, NotebookDocument } from "../ports";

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
  return (
    <div
      className={`${indent ? "pl-10" : ""} group flex items-center gap-3 py-0.5 select-none`}
      aria-label="Insert cell"
    >
      <div className="flex-1 h-px border-t border-divider opacity-40 group-hover:opacity-100 transition-opacity" />
      <div className="inline-flex items-center gap-1.5 opacity-60 group-hover:opacity-100 transition-opacity">
        <Button variant="outline" onClick={() => onInsert("rust")} className="h-6 rounded-full border-divider bg-surface-panel px-2.5 text-[11px] text-on-surface-variant hover:border-outline hover:bg-surface-panel hover:text-primary">
          + Code
        </Button>
        <Button variant="outline" onClick={() => onInsert("markdown")} className="h-6 rounded-full border-divider bg-surface-panel px-2.5 text-[11px] text-on-surface-variant hover:border-outline hover:bg-surface-panel hover:text-primary">
          + Notes
        </Button>
        <Button variant="outline" onClick={() => onInsert("sql")} className="h-6 rounded-full border-divider bg-surface-panel px-2.5 text-[11px] text-on-surface-variant hover:border-outline hover:bg-surface-panel hover:text-primary">
          + SQL
        </Button>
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
  onSetUpRuntime,
  onFocusCell,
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
  onSetUpRuntime: (language: MissingRuntime) => void;
  /** Called with the id of the code cell the user just focused. */
  onFocusCell?: (id: string) => void;
}) {
  const [focusedId, setFocusedId] = useState("");
  // The cell just added opens in edit mode (note) or takes focus (code).
  const [newCellId, setNewCellId] = useState("");
  // A cell with content waits here for the user to confirm its deletion.
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const requestDelete = (id: string, source: string) =>
    source.trim() ? setPendingDelete(id) : onDeleteCell(id);
  const insert = (afterIndex: number, kind: NewCellKind) =>
    setNewCellId(onInsertCell(afterIndex, kind));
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
              startEditing={newCellId === cell.id}
              onChange={(source) => onUpdateCell(cell.id, { source })}
              onDelete={() => requestDelete(cell.id, cell.source)}
            />
          ) : (
            <CodeCell
              index={++codeIndex}
              notebookPath={doc.path}
              cellIndex={idx}
              cached={cachedOutputs[cell.id]}
              cell={{ id: cell.id, language: toLanguage(cell.language), code: cell.source }}
              focused={focusedId === cell.id}
              autoFocus={newCellId === cell.id}
              trusted={trusted}
              showCounter={showCounters}
              onFocus={() => {
                setFocusedId(cell.id);
                onFocusCell?.(cell.id);
              }}
              onRunEnd={onRunEnd}
              registerRun={registerRun}
              onSetUpRuntime={onSetUpRuntime}
              onChangeCode={(source) => onUpdateCell(cell.id, { source })}
              onChangeLanguage={(language) => onUpdateCell(cell.id, { language })}
              onDelete={() => requestDelete(cell.id, cell.source)}
            />
          )}
          <InsertRow indent={showCounters} onInsert={(kind) => insert(idx, kind)} />
        </div>
      ))}

      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this cell?"
        description="Its content is removed from the notebook. Unsaved changes cannot be undone."
        confirmLabel="Delete cell"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) onDeleteCell(pendingDelete);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
