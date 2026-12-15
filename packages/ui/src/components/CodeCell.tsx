import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { go } from "@codemirror/lang-go";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { Prec, type Extension } from "@codemirror/state";
import { keymap, placeholder } from "@codemirror/view";
import {
  Check,
  ChevronDown,
  Copy,
  Lock,
  Play,
  RefreshCw,
  Square,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { codeMirrorTheme } from "../lib/codemirror-theme";
import { shortcutLabel } from "../lib/shortcuts";
import {
  RuntimeMissingError,
  type CachedCellOutput,
  type ExecutionEvent,
  type MissingRuntime,
  type PinMode,
} from "../ports";
import { Button } from "../primitives/button";
import { Kbd } from "../primitives/kbd";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../primitives/dropdown-menu";
import { CellOutput, type TableResult } from "./CellOutput";
import { richFromDisplayData, type RichOutputEvent } from "./outputs/RichOutput";
import { CellPinControl } from "./pinned/CellPinControl";

// Kernels color their output with ANSI escape codes, which the panel shows as plain text.
const ANSI = new RegExp("\\u001b\\[[0-9;?]*[ -/]*[@-~]", "g");
const stripAnsi = (text: string) => text.replace(ANSI, "");

export type CellLanguage = "rust" | "python" | "sql" | "ts" | "js" | "go";

/** The kernel that runs a language; TypeScript and JavaScript share the one Deno kernel. */
export const kernelNameFor = (language: CellLanguage) =>
  language === "python" ? "python3" : language === "ts" || language === "js" ? "deno" : language === "go" ? "gonb" : language;

/** A kernel interrupt: Rust and Python raise KeyboardInterrupt, Go reports `signal: interrupt` as ERROR. */
export const isInterrupt = (ename: string, evalue: string) =>
  ename === "KeyboardInterrupt" || (ename === "ERROR" && evalue.startsWith("signal: interrupt"));

const EXTENSIONS: Record<CellLanguage, () => Extension> = {
  rust,
  python,
  sql,
  ts: () => javascript({ typescript: true }),
  js: () => javascript(),
  go,
};

export interface CellModel {
  id: string;
  language: CellLanguage;
  code: string;
}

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

export function CodeCell({
  index,
  notebookPath,
  cellIndex,
  cached,
  cell,
  focused,
  autoFocus = false,
  trusted,
  showCounter = true,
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
}: {
  /** Counter shown next to the cell. */
  index: number;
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
  showCounter?: boolean;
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
}) {
  const transport = useTransport();
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [stale, setStale] = useState(false);
  const [outputLines, setOutputLines] = useState<string[]>([]);
  const [stderrLines, setStderrLines] = useState<string[]>([]);
  const [resultText, setResultText] = useState<string | null>(null);
  const [table, setTable] = useState<TableResult | null>(null);
  const [richOutputs, setRichOutputs] = useState<RichOutputEvent[]>([]);
  const [errorBlock, setErrorBlock] = useState<ComponentProps<typeof CellOutput>["error"]>(null);
  const [copied, setCopied] = useState(false);
  // The user pressed Stop during the current run.
  const stopped = useRef(false);
  // The panel shows a run restored from the cache, not one made now.
  const [fromCache, setFromCache] = useState(false);

  const clearOutput = () => {
    if (notebookPath) transport.clearCellOutput(notebookPath, cellIndex).catch(() => {});
    setFromCache(false);
    setDurationMs(null);
    setOutputLines([]);
    setStderrLines([]);
    setResultText(null);
    setTable(null);
    setRichOutputs([]);
    setErrorBlock(null);
    setStale(false);
  };

  useEffect(() => {
    if (!running) return;
    const start = performance.now();
    const timer = window.setInterval(() => {
      setElapsedMs(performance.now() - start);
    }, 100);
    return () => window.clearInterval(timer);
  }, [running]);

  // Shows one event in the panel; returns true for an error.
  const applyEvent = (ev: ExecutionEvent): boolean => {
    if (ev.type === "stream") {
      const incoming = stripAnsi(ev.text).replace(/\n$/, "").split("\n");
      const setLines = ev.stream === "stderr" ? setStderrLines : setOutputLines;
      setLines((prev) => [...prev, ...incoming]);
    } else if (ev.type === "execute_result") {
      const plain = ev.data["text/plain"];
      setResultText(stripAnsi(typeof plain === "string" ? plain : JSON.stringify(ev.data)));
    } else if (ev.type === "rich_output") {
      setRichOutputs((prev) => [...prev, ev]);
    } else if (ev.type === "display_data") {
      const rich = richFromDisplayData(ev.data);
      if (rich) setRichOutputs((prev) => [...prev, rich]);
    } else if (ev.type === "table") {
      setTable(ev);
    } else if (ev.type === "error") {
      setErrorBlock({
        title: stripAnsi(`${ev.ename}: ${ev.evalue}`),
        detail: stripAnsi(ev.traceback.join("\n")),
        interrupted: isInterrupt(ev.ename, ev.evalue),
      });
      return true;
    } else if (ev.type === "completed") {
      setDurationMs(ev.duration_ms);
    }
    return false;
  };

  // Restores the run cached for this cell when the notebook opened.
  useEffect(() => {
    if (!cached) return;
    setDurationMs(cached.duration_ms);
    // Start from empty lines: a development double-run of this effect must not repeat them.
    setOutputLines([]);
    setStderrLines([]);
    setRichOutputs([]);
    cached.events.forEach(applyEvent);
    setStale(cached.stale);
    setFromCache(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applyEvent only calls state setters
  }, [cached]);

  const handleRun = async (): Promise<boolean> => {
    if (!trusted || running) return false;
    let failed = false;
    setRunning(true);
    setFromCache(false);
    setStale(false);
    setElapsedMs(0);
    setOutputLines([]);
    setStderrLines([]);
    setResultText(null);
    setTable(null);
    setRichOutputs([]);
    setErrorBlock(null);

    stopped.current = false;
    try {
      await transport.executeCell(
        kernelNameFor(cell.language),
        cell.code,
        (ev: ExecutionEvent) => {
          if (applyEvent(ev)) failed = true;
        },
        notebookPath ? { notebookPath, cellIndex } : undefined,
      );
      // Deno ends an interrupted cell without any error output.
      if (stopped.current && !failed) {
        failed = true;
        setErrorBlock({ title: "Interrupted", detail: "", interrupted: true });
      }
    } catch (err) {
      failed = true;
      if (err instanceof RuntimeMissingError) {
        const name = LANGUAGE_META[err.language].label;
        const setUp = onSetUpRuntime && {
          label: `Configure ${name}`,
          onClick: () => onSetUpRuntime(err.language),
        };
        setErrorBlock({
          title: `${name} is not set up on this machine yet.`,
          detail: "Configure it, then run the cell again.",
          setUp,
        });
      } else {
        setErrorBlock({
          title: "Execution failed",
          detail: String(err),
        });
      }
    } finally {
      setRunning(false);
    }
    onRunEnd?.(!failed);
    return !failed;
  };

  // The host calls the latest closure, so it always runs the current code.
  const runRef = useRef(handleRun);
  runRef.current = handleRun;
  useEffect(() => {
    registerRun?.(cell.id, () => runRef.current());
    return () => registerRun?.(cell.id, null);
  }, [registerRun, cell.id]);

  // A background cell's process is stopped before it stops being one, so unpinning never orphans it.
  const handlePinChange = async (next: PinMode | null) => {
    if (pin === "background" && next !== "background" && notebookPath) {
      try {
        await transport.stopBackgroundTask({ notebookPath, cellId: cell.id });
      } catch {
        toast.error("The background task could not be stopped, so the cell stays pinned.");
        return;
      }
    }
    onChangePin?.(next);
  };

  const handleCodeChange = (next: string) => {
    onChangeCode(next);
    if (hasRun) setStale(true);
  };

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  // A finished run (even one without output) keeps its panel until Clear.
  const hasRun = durationMs !== null || errorBlock !== null;
  const langMeta = LANGUAGE_META[cell.language];
  const languageExtension = EXTENSIONS[cell.language]();

  return (
    <div
      data-testid="code-cell"
      data-language={cell.language}
      className="flex items-stretch gap-3"
      onClick={onFocus}
    >
      {showCounter && (
        <div className="w-7 pt-4 flex flex-col items-end shrink-0 select-none">
          <div className="flex items-center gap-1">
            {stale && <span className="w-1.5 h-1.5 rounded-full bg-amber" aria-hidden="true" />}
            <span
              className={`font-mono text-[11px] tabular-nums font-medium ${
                errorBlock
                  ? "text-on-error-container"
                  : running
                    ? "text-amber"
                    : focused
                      ? "text-on-primary-container"
                      : "text-on-surface-muted"
              }`}
            >
              [{index}]
            </span>
          </div>
          {stale && (
            <span
              className="w-px flex-1 mt-2 mr-0.5 bg-amber/30"
              aria-hidden="true"
            />
          )}
        </div>
      )}

      <article
        className={`flex-1 min-w-0 rounded-[14px] bg-surface-card border overflow-hidden transition-shadow ${
          focused
            ? "active-cell-glow border-transparent"
            : "border-divider cell-elevation"
        }`}
        style={errorBlock ? { borderLeft: "3px solid var(--qs-error)" } : undefined}
      >
        {running && <div className="compiling-shimmer-bar w-full" aria-hidden="true" />}

        <div className="p-4 flex flex-col gap-3">
          <header className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {dragHandle}
              <DropdownMenu>
                <DropdownMenuTrigger
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium cursor-pointer hover:opacity-90 transition-opacity ${langMeta.pillClass}`}
                >
                  <span>{langMeta.label}</span>
                  <ChevronDown className="w-3 h-3" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="min-w-[150px]">
                  <DropdownMenuItem onClick={() => onChangeLanguage("rust")}>
                    Rust (EvCxR)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onChangeLanguage("python")}>
                    Python (ipykernel)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onChangeLanguage("sql")}>
                    SQL • DuckDB (Embedded)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onChangeLanguage("ts")}>
                    TypeScript (Deno)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onChangeLanguage("js")}>
                    JavaScript (Deno)
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onChangeLanguage("go")}>
                    Go (GoNB)
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {running && (
                <span
                  role="status"
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-container text-on-amber-container text-[11px] font-medium tabular-nums"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber" />
                  <span>Running… {(elapsedMs / 1000).toFixed(1)}s</span>
                </span>
              )}

              {!running && !errorBlock && stale && (
                <span
                  role="status"
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-container text-on-amber-container text-[11px] font-medium"
                >
                  Edited • Stale
                </span>
              )}

            </div>

            <div className="flex items-center gap-2">
            {onChangePin && (
              <CellPinControl
                pin={pin}
                running={running}
                allowBackground={cell.language !== "sql"}
                onChange={(next) => void handlePinChange(next)}
              />
            )}
            <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-surface-inset border border-divider">
              {running ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    stopped.current = true;
                    void transport.interruptKernel();
                  }}
                  className="h-6 px-2 rounded-full text-[11px] text-on-surface-variant hover:text-on-surface gap-1"
                >
                  <Square className="w-3 h-3" />
                  <span>Stop</span>
                  <Kbd>{shortcutLabel("interrupt")}</Kbd>
                </Button>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={!trusted}
                    onClick={() => void handleRun()}
                    data-testid="cell-run"
                    aria-label={stale ? "Re-run cell" : "Run cell"}
                    className="w-6 h-6 rounded-full text-primary hover:bg-surface-hover disabled:opacity-40"
                  >
                    {!trusted ? (
                      <Lock className="w-3.5 h-3.5 text-on-surface-muted" />
                    ) : stale ? (
                      <RefreshCw className="w-3.5 h-3.5 text-amber" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() =>
                      void handleCopy(
                        errorBlock ? `${errorBlock.title}\n${errorBlock.detail}` : cell.code,
                      )
                    }
                    aria-label={errorBlock ? "Copy diagnostic" : "Copy cell code"}
                    className="w-6 h-6 rounded-full text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald" /> : <Copy className="w-3.5 h-3.5" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={onDelete}
                    aria-label="Delete cell"
                    className="w-6 h-6 rounded-full text-on-surface-muted hover:text-on-error-container hover:bg-surface-hover"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </>
              )}
            </div>
            </div>
          </header>

          <CodeMirror
            value={cell.code}
            autoFocus={autoFocus}
            onChange={handleCodeChange}
            // The default light theme paints a white editor; the Quiet Studio theme replaces it.
            theme="none"
            extensions={[
              languageExtension,
              codeMirrorTheme,
              // Highest precedence: the default Enter bindings would add a line before the cell runs.
              Prec.highest(
                keymap.of(
                  ["Shift-Enter", "Mod-Enter"].map((key) => ({
                    key,
                    run: () => {
                      void handleRun();
                      return true;
                    },
                  })),
                ),
              ),
              placeholder(cell.language === "sql" ? "-- Write SQL query…" : "// Write code…"),
            ]}
            basicSetup={{
              lineNumbers: Boolean(errorBlock),
              foldGutter: false,
              highlightActiveLine: false,
            }}
            className="font-mono text-[13px] leading-[1.6] [&_.cm-editor.cm-focused]:outline-none"
          />

          {(running ? outputLines.length + stderrLines.length > 0 : hasRun) && (
            <div data-testid="cell-output" className={stale ? "opacity-75 transition-opacity" : undefined}>
              <CellOutput
                index={index}
                running={running}
                durationMs={durationMs}
                stdout={outputLines}
                stderr={stderrLines}
                result={resultText}
                table={table}
                rich={richOutputs}
                trusted={trusted}
                error={errorBlock}
                cached={fromCache}
                stale={stale}
                onClear={clearOutput}
              />
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
