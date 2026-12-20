import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { CellActions } from "../components/cells/CellActions";
import { mirrorStore } from "../stores/mirrorStore";
import { SortableCellList } from "../components/cells/SortableCellList";
import { PinnedBar } from "../components/pinned/PinnedBar";
import { useTransport } from "../context/transport-context";
import { useI18n, type TranslationKey } from "../i18n";
import { usePreferences } from "../lib/preferences-context";
import { applyTaskEvent, taskKey, useTasksByCell } from "../stores/pinnedStore";
import { CodeCell, type CellLanguage } from "../components/CodeCell";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { MarkdownCell } from "../components/MarkdownCell";
import { Button } from "../primitives/button";
import type { CachedCellOutput, Cell, MissingRuntime, NotebookDocument, PinMode } from "../ports";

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

/**
 * "+ Code" adds a cell in the default language of the preferences, "+ Notes" a note. Only those two:
 * the language pill on the cell switches it to SQL, TypeScript, Go and the others.
 */
export const insertKinds = (codeLanguage: CellLanguage): { kind: NewCellKind; label: TranslationKey }[] => [
  { kind: codeLanguage, label: "insert.code" },
  { kind: "markdown", label: "insert.notes" },
];

/** The "+ Code" / "+ Notes" row under a cell: it shows while the cell above is hovered or focused, or always when `always`. */
function InsertRow({ onInsert, always = false, className = "" }: { onInsert: (kind: NewCellKind) => void; always?: boolean; className?: string }) {
  const { t } = useI18n();
  const { defaultCellLanguage } = usePreferences();
  return (
    // The negative margin lays the row over the gaps around it, so a hidden row costs almost no height.
    <div role="group" className={`group relative z-10 -my-2 flex items-center gap-3 py-0.5 select-none ${className}`} aria-label={t("insert.ariaLabel")}>
      <div className="flex-1 h-px border-t border-divider opacity-40 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity" />
      {/* Shown on hover and keyboard focus only; once visible the pills are fully opaque for 4.5:1 contrast. */}
      <div
        className={`inline-flex flex-wrap justify-center items-center gap-1.5 transition-opacity duration-150 ${
          always ? "" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 group-hover/slot:opacity-100 group-focus-within/slot:opacity-100"
        }`}
      >
        {insertKinds(defaultCellLanguage).map(({ kind, label }) => (
          <Button key={label} variant="outline" onClick={() => onInsert(kind)} className={INSERT_BUTTON}>
            {t(label)}
          </Button>
        ))}
      </div>
      <div className="flex-1 h-px border-t border-divider opacity-40 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity" />
    </div>
  );
}

/** A cell as it reads in the `.md` file, for the system clipboard. */
const cellMarkdown = (cell: Cell) =>
  cell.kind === "markdown" ? cell.source : `\`\`\`${cell.language}\n${cell.source}\n\`\`\``;

export function NotebookView({
  trusted,
  doc,
  cachedOutputs,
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
  onPasteCell,
  onOpenEditorSettings,
  onMirror,
}: {
  trusted: boolean;
  doc: NotebookDocument;
  /** Runs cached for the cells of `doc`, by cell id. */
  cachedOutputs: Record<string, CachedCellOutput>;
  fullWidth: boolean;
  onUpdateCell: (id: string, patch: { source?: string; language?: string; readonly?: boolean }) => void;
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
  /** Inserts a copy of `cell` after `afterIndex` and returns its id. */
  onPasteCell?: (afterIndex: number, cell: Cell) => string;
  onOpenEditorSettings?: () => void;
  /** Called when a cell starts mirroring its output, so the host can show the inspector. */
  onMirror?: () => void;
}) {
  const transport = useTransport();
  const { t } = useI18n();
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

  // A mirrored cell that left the notebook takes its mirror with it.
  const cellIds = doc.cells.map((c) => c.id).join(" ");
  useEffect(() => {
    const mirrored = mirrorStore.get().cellId;
    if (mirrored && !cellIds.split(" ").includes(mirrored)) mirrorStore.clear();
  }, [cellIds]);

  // The cell last cut or copied, pasted below another one; the system clipboard gets its Markdown too.
  const [clipboard, setClipboard] = useState<Cell | null>(null);
  const copyCell = (cell: Cell) => {
    setClipboard(cell);
    navigator.clipboard?.writeText(cellMarkdown(cell)).catch(() => {});
  };
  const actionsFor = (cell: Cell, idx: number): CellActions => ({
    onMoveUp: idx > 0 ? () => onReorder(idx, idx - 1) : undefined,
    onMoveDown: idx < doc.cells.length - 1 ? () => onReorder(idx, idx + 1) : undefined,
    onCopyLink: () => {
      navigator.clipboard
        ?.writeText(`${doc.path}#cell-${idx + 1}`)
        .then(() => toast.success(t("cellActions.linkCopied")))
        .catch(() => {});
    },
    onCut: () => {
      copyCell(cell);
      onDeleteCell(cell.id);
    },
    onCopy: () => copyCell(cell),
    onPasteBelow: clipboard && onPasteCell ? () => setNewCellId(onPasteCell(idx, clipboard)) : undefined,
    onDuplicate: onPasteCell ? () => setNewCellId(onPasteCell(idx, cell)) : undefined,
    onToggleReadonly:
      cell.kind === "code" ? () => onUpdateCell(cell.id, { readonly: !cell.readonly }) : undefined,
    onMirror:
      cell.kind === "code"
        ? () => {
            mirrorStore.toggle(cell.id);
            if (mirrorStore.get().cellId) onMirror?.();
          }
        : undefined,
    onEditorSettings: cell.kind === "code" ? onOpenEditorSettings : undefined,
    onDelete: () => requestDelete(cell.id, cell.source),
  });

  return (
    <div
      className="mx-auto flex flex-col gap-[var(--qs-density-gap)]"
      style={{ maxWidth: fullWidth ? "100%" : 860 }}
    >
      {/* The list gap and the first cell's own top padding would leave a blank band under this row. */}
      <InsertRow onInsert={(kind) => insert(-1, kind)} always className="-mb-3" />

      <SortableCellList ids={doc.cells.map((c) => c.id)} onReorder={onReorder}>
      {(id, { handle }) => {
        const idx = doc.cells.findIndex((c) => c.id === id);
        const cell = doc.cells[idx];
        if (!cell) return null;
        return (
        <div className="group/slot flex flex-col gap-1">
          {cell.kind === "markdown" ? (
            <MarkdownCell
              dragHandle={handle}
              onInsertCodeCell={(language) => insert(idx, language)}
              source={cell.source}
              startEditing={newCellId === cell.id}
              onChange={(source) => onUpdateCell(cell.id, { source })}
              onDelete={() => requestDelete(cell.id, cell.source)}
              actions={actionsFor(cell, idx)}
            />
          ) : (
            <CodeCell
              notebookPath={doc.path}
              cellIndex={idx}
              cached={cachedOutputs[cell.id]}
              cell={{ id: cell.id, language: toLanguage(cell.language), code: cell.source }}
              focused={focusedId === cell.id}
              autoFocus={newCellId === cell.id}
              trusted={trusted}
              dragHandle={handle}
              pin={cell.pin ?? null}
              onChangePin={(pin) => onChangePin(cell.id, pin)}
              actions={actionsFor(cell, idx)}
              readonly={cell.readonly ?? false}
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
          <InsertRow onInsert={(kind) => insert(idx, kind)} />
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
        title={t("notebook.deleteCellTitle")}
        description={t("notebook.deleteCellBody")}
        confirmLabel={t("notebook.deleteCell")}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) onDeleteCell(pendingDelete);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
