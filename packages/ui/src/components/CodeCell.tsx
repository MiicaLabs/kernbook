import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import CodeMirror from "@uiw/react-codemirror";
import { go } from "@codemirror/lang-go";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import { EditorView, keymap, placeholder } from "@codemirror/view";
import {
  Check,
  ChevronDown,
  Copy,
  Lock,
  Play,
  RefreshCw,
  Square,
} from "lucide-react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useI18n, type TranslationKey } from "../i18n";
import { codeMirrorTheme } from "../lib/codemirror-theme";
import { usePreferences } from "../lib/preferences-context";
import { shortcutLabel } from "../lib/shortcuts";
import {
  RuntimeMissingError,
  type CachedCellOutput,
  type ExecutionEvent,
  type MissingRuntime,
  type PinMode,
} from "../ports";
import { Badge } from "../primitives/badge";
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
import { CellContextMenu, CellToolbar, type CellActions } from "./cells/CellActions";
import { useMirror } from "../stores/mirrorStore";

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

const LANGUAGE_MENU: Record<CellLanguage, TranslationKey> = {
  rust: "cell.langRust",
  python: "cell.langPython",
  sql: "cell.langSql",
  ts: "cell.langTs",
  js: "cell.langJs",
  go: "cell.langGo",
};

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
  const prefs = usePreferences();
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
        setErrorBlock({ title: t("cell.interrupted"), detail: "", interrupted: true });
      }
    } catch (err) {
      failed = true;
      if (err instanceof RuntimeMissingError) {
        const name = LANGUAGE_META[err.language].label;
        const setUp = onSetUpRuntime && {
          label: t("cell.configure", { name }),
          onClick: () => onSetUpRuntime(err.language),
        };
        setErrorBlock({
          title: t("cell.notSetUp", { name }),
          detail: t("cell.configureThenRun"),
          setUp,
        });
      } else {
        setErrorBlock({
          title: t("cell.executionFailed"),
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
        toast.error(t("cell.bgStopFailed"));
        return;
      }
    }
    onChangePin?.(next);
  };

  const handleCodeChange = (next: string) => {
    onChangeCode(next);
    if (hasRun) setStale(true);
  };
  // CodeMirror reconfigures the whole editor whenever `onChange`, `extensions` or `basicSetup` change identity,
  // so they stay stable across the renders that typing, the run timer and streamed output cause.
  const changeRef = useRef(handleCodeChange);
  changeRef.current = handleCodeChange;
  const onEditorChange = useCallback((next: string) => changeRef.current(next), []);

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  // A finished run (even one without output) keeps its panel until Clear.
  const hasRun = durationMs !== null || errorBlock !== null;
  const langMeta = LANGUAGE_META[cell.language];
  const mirror = useMirror();
  const mirrored = mirror.cellId === cell.id;
  const lineNumbers = prefs.showLineNumbers || Boolean(errorBlock);
  const basicSetup = useMemo(() => ({ lineNumbers, foldGutter: false, highlightActiveLine: false }), [lineNumbers]);
  const placeholderText = cell.language === "sql" ? t("cell.placeholderSql") : t("cell.placeholderCode");
  const extensions = useMemo(
    () => [
      EXTENSIONS[cell.language](),
      codeMirrorTheme,
      // Highest precedence: the default Enter bindings would add a line before the cell runs.
      Prec.highest(
        keymap.of(
          ["Shift-Enter", "Mod-Enter"].map((key) => ({
            key,
            run: () => {
              void runRef.current();
              return true;
            },
          })),
        ),
      ),
      placeholder(placeholderText),
      EditorState.tabSize.of(prefs.tabSize),
      ...(prefs.wordWrap ? [EditorView.lineWrapping] : []),
    ],
    [cell.language, placeholderText, prefs.tabSize, prefs.wordWrap],
  );

  const showOutput = running ? outputLines.length + stderrLines.length > 0 : hasRun;
  const output = (
    <CellOutput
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
  );
  const cellActions: CellActions = {
    ...actions,
    readonly,
    mirrored,
    onDelete,
    onClearOutput: hasRun ? clearOutput : undefined,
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
              running={running}
              allowBackground={cell.language !== "sql"}
              onChange={(next) => void handlePinChange(next)}
            />
          )
        }
      />
      <article
        className={`flex-1 min-w-0 rounded-cell bg-surface-card border overflow-hidden transition-[box-shadow,border-color] duration-150 ${
          focused
            ? "active-cell-glow border-[var(--qs-active-border)]"
            : "border-divider cell-elevation"
        }`}
        style={errorBlock ? { borderLeft: "3px solid var(--qs-error)" } : undefined}
      >
        {running && <div className="compiling-shimmer-bar w-full" aria-hidden="true" />}

        <div className="flex flex-col gap-3 p-[var(--qs-density-pad)]">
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
                    {t(LANGUAGE_MENU["rust"])}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onChangeLanguage("python")}>
                    {t(LANGUAGE_MENU["python"])}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onChangeLanguage("sql")}>
                    {t(LANGUAGE_MENU["sql"])}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onChangeLanguage("ts")}>
                    {t(LANGUAGE_MENU["ts"])}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onChangeLanguage("js")}>
                    {t(LANGUAGE_MENU["js"])}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onChangeLanguage("go")}>
                    {t(LANGUAGE_MENU["go"])}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {running && (
                <span
                  role="status"
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-container text-on-amber-container text-[11px] font-medium tabular-nums"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-amber" />
                  <span>{t("cell.running", { seconds: (elapsedMs / 1000).toFixed(1) })}</span>
                </span>
              )}

              {!running && !errorBlock && stale && (
                <span
                  role="status"
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-container text-on-amber-container text-[11px] font-medium"
                >
                  {t("cell.stale")}
                </span>
              )}

              {readonly && (
                <Badge variant="outline" data-testid="cell-readonly" className="gap-1 border-divider text-[11px] text-on-surface-variant">
                  <Lock aria-hidden className="size-3" />
                  {t("cellActions.readonly")}
                </Badge>
              )}

            </div>

            <div className="flex items-center gap-2">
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
                  <span>{t("cell.stop")}</span>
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
                    aria-label={stale ? t("cell.rerun") : t("cell.run")}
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
                    aria-label={errorBlock ? t("cell.copyDiagnostic") : t("cell.copyCode")}
                    className="w-6 h-6 rounded-full text-on-surface-muted hover:text-on-surface hover:bg-surface-hover"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald" /> : <Copy className="w-3.5 h-3.5" />}
                  </Button>
                </>
              )}
            </div>
            </div>
          </header>

          <CodeMirror
            value={cell.code}
            autoFocus={autoFocus}
            onChange={onEditorChange}
            editable={!readonly}
            readOnly={readonly}
            // The default light theme paints a white editor; the Quiet Studio theme replaces it.
            theme="none"
            extensions={extensions}
            basicSetup={basicSetup}
            className="text-[length:var(--qs-code-font-size)] leading-[1.6] [font-family:var(--qs-code-font)] [&_.cm-editor.cm-focused]:outline-none"
          />

          {showOutput && (
            <div data-testid="cell-output" className={stale ? "opacity-75 transition-opacity" : undefined}>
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
