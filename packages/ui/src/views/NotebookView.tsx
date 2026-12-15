import { useRef, useState } from "react";
import { SortableCellList } from "../components/cells/SortableCellList";
import { PinnedBar } from "../components/pinned/PinnedBar";
import { useTransport } from "../context/transport-context";
import { applyTaskEvent, taskKey, useTasksByCell } from "../stores/pinnedStore";
import { CodeCell, type CellLanguage } from "../components/CodeCell";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { MarkdownCell } from "../components/MarkdownCell";
import { Button } from "../primitives/button";
import type { CachedCellOutput, MissingRuntime, NotebookDocument, PinMode } from "../ports";

/** What the insert bar can add: a code cell in a language, or a Markdown note. */
export type NewCellKind = CellLanguage | "markdown";

/** Fence tags the Rust parser keeps verbatim (`typescript`, `javascript`) map to the short ids. */
const TAGS: Record<string, CellLanguage> = {
  sql: "sql",
  ts: "ts",
  typescript: "ts",
  js: "js",
  javascript: "js",
  go: "go",
  golang: "go",
};

const toLanguage = (l: string): CellLanguage => (l.startsWith("python") ? "python" : (TAGS[l] ?? "rust"));

const INSERT_BUTTON =
  "h-6 rounded-full border-divider bg-surface-panel px-2.5 text-[11px] text-on-surface-variant hover:border-outline hover:bg-surface-panel hover:text-primary";

const INSERT_KINDS: { kind: NewCellKind; label: string }[] = [
  { kind: "rust", label: "+ Code" },
  { kind: "markdown", label: "+ Notes" },
  { kind: "sql", label: "+ SQL" },
  { kind: "ts", label: "+ TypeScript" },
  { kind: "js", label: "+ JavaScript" },
  { kind: "go", label: "+ Go" },
];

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
        {INSERT_KINDS.map(({ kind, label }) => (
          <Button key={kind} variant="outline" onClick={() => onInsert(kind)} className={INSERT_BUTTON}>
            {label}
          </Button>
        ))}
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
  onReorder,
  onChangePin,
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
  onReorder: (fromIndex: number, toIndex: number) => void;
  onChangePin: (id: string, pin: PinMode | null) => void;
}) {
  const transport = useTransport();
  const runs = useRef(new Map<string, () => Promise<boolean>>());
  const register = (id: string, run: (() => Promise<boolean>) | null) => {
    if (run) runs.current.set(id, run);
    else runs.current.delete(id);
    registerRun(id, run);
  };
  const pinnedCells = doc.cells.flatMap((c) => (c.kind === "code" && c.pin ? [{ ...c, pin: c.pin }] : []));
  const tasks = useTasksByCell(doc.path, pinnedCells.map((c) => c.id));
  // Background tasks run the cell's code in an isolated process; SQL has no runner.
  const background = (cellId: string, action: "start" | "restart") => {
    const cell = doc.cells.find((c) => c.id === cellId);
    if (cell?.kind !== "code") return;
    const language = toLanguage(cell.language);
    if (language === "sql") return;
    const ref = { notebookPath: doc.path, cellId };
    const key = taskKey(doc.path, cellId);
    const run = action === "start" ? transport.startBackgroundTask : transport.restartBackgroundTask;
    void run(ref, language, cell.source, doc.crates, (e) => applyTaskEvent(key, e)).catch((err) =>
      applyTaskEvent(key, { type: "state_changed", state: { state: "failed", message: String(err) } }),
    );
  };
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

      <SortableCellList ids={doc.cells.map((c) => c.id)} onReorder={onReorder}>
      {(id, { handle }) => {
        const idx = doc.cells.findIndex((c) => c.id === id);
        const cell = doc.cells[idx];
        if (!cell) return null;
        return (
        <div className="flex flex-col gap-3">
          {cell.kind === "markdown" ? (
            <MarkdownCell
              dragHandle={handle}
              onInsertCodeCell={(language) => insert(idx, language)}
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
              dragHandle={handle}
              pin={cell.pin ?? null}
              onChangePin={(pin) => onChangePin(cell.id, pin)}
              onFocus={() => {
                setFocusedId(cell.id);
                onFocusCell?.(cell.id);
              }}
              onRunEnd={onRunEnd}
              registerRun={register}
              onSetUpRuntime={onSetUpRuntime}
              onChangeCode={(source) => onUpdateCell(cell.id, { source })}
              onChangeLanguage={(language) => onUpdateCell(cell.id, { language })}
              onDelete={() => requestDelete(cell.id, cell.source)}
            />
          )}
          <InsertRow indent={showCounters} onInsert={(kind) => insert(idx, kind)} />
        </div>
        );
      }}
      </SortableCellList>

      <PinnedBar
        items={pinnedCells.map((c) => ({
          cellId: c.id,
          pin: c.pin,
          language: toLanguage(c.language),
          preview: c.source.split("\n")[0]?.slice(0, 80) ?? "",
        }))}
        tasks={tasks}
        onRun={(id) => void runs.current.get(id)?.()}
        onJump={(id) =>
          document.querySelector(`[data-cell-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "center" })
        }
        onStart={(id) => background(id, "start")}
        onStop={(id) => void transport.stopBackgroundTask({ notebookPath: doc.path, cellId: id })}
        onRestart={(id) => background(id, "restart")}
      />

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
