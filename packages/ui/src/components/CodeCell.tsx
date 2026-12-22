import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import type { CachedCellOutput, MissingRuntime, PinMode } from "../ports";
import { CellOutput } from "./CellOutput";
import { CellPinControl } from "./pinned/CellPinControl";
import { CellContextMenu, CellToolbar, type CellActions } from "./cells/CellActions";
import { useMirror } from "../stores/mirrorStore";
import { CellEditor } from "./code-cell/CellEditor";
import { CellHeader } from "./code-cell/CellHeader";
import type { CellLanguage, CellModel } from "./code-cell/languages";
import { useCellRun } from "./code-cell/use-cell-run";

export { kernelNameFor, LANGUAGE_META, type CellLanguage, type CellModel } from "./code-cell/languages";
export { isInterrupt, OUTPUT_LINE_LIMIT } from "./code-cell/run-output";

export function CodeCell({
  notebookPath,
  cellIndex,
  cached,
  cell,
  focused,
  autoFocus = false,
  trusted,
  pin = null,
  dragHandle,
  onFocus,
  onRunEnd,
  registerRun,
  onSetUpRuntime,
  onChangeCode,
  onChangeLanguage,
  onChangePin,
  onDelete,
  actions,
  readonly = false,
}: {
  /** File of the open notebook; empty until it is saved, and then nothing is cached. */
  notebookPath: string;
  /** Position of the cell in the notebook, which is how its cached run is found. */
  cellIndex: number;
  /** The run cached for this cell when the notebook opened. */
  cached?: CachedCellOutput;
  cell: CellModel;
  focused: boolean;
  /** Puts the caret in the editor when the cell mounts, for a cell just inserted. */
  autoFocus?: boolean;
  trusted: boolean;
  /** How the cell is pinned; the pin control shows only when `onChangePin` is given. */
  pin?: PinMode | null;
  /** Drag handle rendered at the start of the header. */
  dragHandle?: ReactNode;
  onFocus: () => void;
  /** Called after every run, with whether it succeeded, so the host can refresh the kernel status and variables. */
  onRunEnd?: (ok: boolean) => void;
  /** Lets the host run this cell; the promise resolves to false when the run failed. */
  registerRun?: (id: string, run: (() => Promise<boolean>) | null) => void;
  /** Starts the setup of a language whose runtime is missing; without it the failed run offers no button. */
  onSetUpRuntime?: (language: MissingRuntime) => void;
  onChangeCode: (code: string) => void;
  onChangeLanguage: (lang: CellLanguage) => void;
  onChangePin?: (pin: PinMode | null) => void;
  onDelete: () => void;
  /** The menu and toolbar actions the notebook provides; delete and clear output come from the cell itself. */
  actions?: Omit<CellActions, "onDelete" | "onClearOutput" | "readonly">;
  /** Locked by the `readonly` fence attribute: the editor refuses edits, the cell still runs. */
  readonly?: boolean;
}) {
  const transport = useTransport();
  const { t } = useI18n();
  const r = useCellRun({ notebookPath, cellIndex, cached, cell, trusted, onRunEnd, registerRun, onSetUpRuntime });

  // A background cell's process is stopped before it stops being one, so unpinning never orphans it.
  const handlePinChange = async (next: PinMode | null) => {
    if (pin === "background" && next !== "background" && notebookPath) {
      try {
        await transport.stopBackgroundTask({ notebookPath, cellId: cell.id });
      } catch {
        toast.error(t("cell.bgStopFailed"));
        return;
      }
    }
    onChangePin?.(next);
  };

  const handleCodeChange = (next: string) => {
    onChangeCode(next);
    r.markEdited();
  };

  const mirror = useMirror();
  const mirrored = mirror.cellId === cell.id;

  const showOutput = r.running ? r.outputLines.length + r.stderrLines.length > 0 : r.hasRun;
  const output = (
    <CellOutput
      running={r.running}
      durationMs={r.durationMs}
      stdout={r.outputLines}
      stderr={r.stderrLines}
      result={r.resultText}
      table={r.table}
      rich={r.richOutputs}
      trusted={trusted}
      error={r.errorBlock}
      cached={r.fromCache}
      stale={r.stale}
      onClear={r.clearOutput}
    />
  );
  const cellActions: CellActions = {
    ...actions,
    readonly,
    mirrored,
    onDelete,
    onClearOutput: r.hasRun ? r.clearOutput : undefined,
  };

  const body = (
    <div
      data-testid="code-cell"
      data-language={cell.language}
      className="group/cell relative flex items-stretch gap-3"
      onClick={onFocus}
    >
      <CellToolbar
        actions={cellActions}
        pinControl={
          onChangePin && (
            <CellPinControl
              pin={pin}
              running={r.running}
              allowBackground={cell.language !== "sql"}
              onChange={(next) => void handlePinChange(next)}
            />
          )
        }
      />
      <article
        className={`flex-1 min-w-0 rounded-cell bg-surface-card border overflow-hidden transition-[box-shadow,border-color] duration-150 ${
          focused
            ? "active-cell-glow border-active-border"
            : "border-divider cell-elevation"
        }`}
      >
        {r.running && <div className="compiling-shimmer-bar w-full" aria-hidden="true" />}

        <div className="flex flex-col gap-3 p-density-pad">
          <CellHeader
            language={cell.language}
            dragHandle={dragHandle}
            trusted={trusted}
            running={r.running}
            stale={r.stale}
            failed={Boolean(r.errorBlock)}
            readonly={readonly}
            elapsedMs={r.elapsedMs}
            onRun={() => void r.run()}
            onStop={r.stop}
            onChangeLanguage={onChangeLanguage}
          />

          <CellEditor
            language={cell.language}
            code={cell.code}
            autoFocus={autoFocus}
            readonly={readonly}
            forceLineNumbers={Boolean(r.errorBlock)}
            runRef={r.runRef}
            onChange={handleCodeChange}
          />

          {showOutput && (
            <div data-testid="cell-output" className={r.stale ? "opacity-75 transition-opacity" : undefined}>
              {output}
            </div>
          )}
        </div>
      </article>
      {mirrored && mirror.target && showOutput && createPortal(<div data-testid="cell-output-mirror">{output}</div>, mirror.target)}
    </div>
  );
  return <CellContextMenu actions={cellActions}>{body}</CellContextMenu>;
}
