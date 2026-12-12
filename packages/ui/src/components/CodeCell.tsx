import { useEffect, useRef, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  Lightbulb,
  Lock,
  Play,
  RefreshCw,
  Square,
  Trash2,
} from "lucide-react";
import { useTransport } from "../context/transport-context";
import type { ExecutionEvent } from "../ports";
import { Button } from "../primitives/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../primitives/dropdown-menu";
import { VirtualizedOutput } from "./VirtualizedOutput";

export type CellLanguage = "rust" | "python" | "sql";

export interface CellModel {
  id: string;
  language: CellLanguage;
  code: string;
  initialOutputLines?: string[];
  initialResult?: string | null;
  initialDurationMs?: number | null;
  initialStale?: boolean;
  initialError?: {
    title: string;
    detail: string;
    hint?: string;
  } | null;
}

const LANGUAGE_META: Record<CellLanguage, { label: string; pillClass: string }> = {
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
};

export function CodeCell({
  index,
  cell,
  focused,
  trusted,
  showCounter = true,
  onFocus,
  onRunEnd,
  registerRun,
  onChangeCode,
  onChangeLanguage,
  onDelete,
}: {
  index: number;
  cell: CellModel;
  focused: boolean;
  trusted: boolean;
  showCounter?: boolean;
  onFocus: () => void;
  /** Called after every run, so the host can refresh the kernel status. */
  onRunEnd?: () => void;
  /** Lets the host run this cell; the promise resolves to false when the run failed. */
  registerRun?: (id: string, run: (() => Promise<boolean>) | null) => void;
  onChangeCode: (code: string) => void;
  onChangeLanguage: (lang: CellLanguage) => void;
  onDelete: () => void;
}) {
  const transport = useTransport();
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [durationMs, setDurationMs] = useState<number | null>(
    cell.initialDurationMs ?? null,
  );
  const [stale, setStale] = useState(cell.initialStale ?? false);
  const [outputLines, setOutputLines] = useState<string[]>(
    cell.initialOutputLines ?? [],
  );
  const [resultPill, setResultPill] = useState<string | null>(
    cell.initialResult ?? null,
  );
  const [errorBlock, setErrorBlock] = useState(cell.initialError ?? null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!running) return;
    const start = performance.now();
    const timer = window.setInterval(() => {
      setElapsedMs(performance.now() - start);
    }, 100);
    return () => window.clearInterval(timer);
  }, [running]);

  const handleRun = async (): Promise<boolean> => {
    if (!trusted || running) return false;
    let failed = false;
    setRunning(true);
    setStale(false);
    setElapsedMs(0);
    setOutputLines([]);
    setResultPill(null);
    setErrorBlock(null);

    const kernelName =
      cell.language === "python" ? "python3" : cell.language;

    try {
      await transport.executeCell(kernelName, cell.code, (ev: ExecutionEvent) => {
        if (ev.type === "stream") {
          const incoming = ev.text.replace(/\n$/, "").split("\n");
          setOutputLines((prev) => [...prev, ...incoming]);
        } else if (ev.type === "execute_result") {
          const plain = ev.data["text/plain"];
          setResultPill(typeof plain === "string" ? plain : JSON.stringify(ev.data));
        } else if (ev.type === "error") {
          failed = true;
          setErrorBlock({
            title: `${ev.ename}: ${ev.evalue}`,
            detail: ev.traceback.join("\n"),
          });
        } else if (ev.type === "completed") {
          setDurationMs(ev.duration_ms);
        }
      });
    } catch (err) {
      failed = true;
      setErrorBlock({
        title: "Execution failed",
        detail: String(err),
      });
    } finally {
      setRunning(false);
      onRunEnd?.();
    }
    return !failed;
  };

  // The host calls the latest closure, so it always runs the current code.
  const runRef = useRef(handleRun);
  runRef.current = handleRun;
  useEffect(() => {
    registerRun?.(cell.id, () => runRef.current());
    return () => registerRun?.(cell.id, null);
  }, [registerRun, cell.id]);

  const handleCodeChange = (next: string) => {
    onChangeCode(next);
    if (durationMs !== null || outputLines.length > 0) {
      setStale(true);
    }
  };

  const handleCopy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const langMeta = LANGUAGE_META[cell.language];
  const languageExtension =
    cell.language === "sql" ? sql() : cell.language === "python" ? python() : rust();

  return (
    <div className="flex items-stretch gap-3" onClick={onFocus}>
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
                    SQL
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

              {!running && !errorBlock && !stale && durationMs !== null && (
                <span
                  role="status"
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-container text-on-emerald-container font-mono text-[11px] tabular-nums"
                >
                  ✓ {durationMs} ms
                </span>
              )}

              {!running && errorBlock && (
                <span
                  role="status"
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-error-container text-on-error-container font-mono text-[11px] tabular-nums"
                >
                  Failed {durationMs !== null ? `• ${(durationMs / 1000).toFixed(1)}s` : ""}
                </span>
              )}

              {outputLines.length > 100 && (
                <span className="px-2.5 py-0.5 rounded-full bg-surface-inset border border-divider font-mono text-[11px] text-on-surface-variant tabular-nums">
                  {outputLines.length.toLocaleString()} lines • Virtualized
                </span>
              )}
            </div>

            <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-surface-inset border border-divider">
              {running ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void transport.interruptKernel()}
                  className="h-6 px-2 rounded-full text-[11px] text-on-surface-variant hover:text-on-surface gap-1"
                >
                  <Square className="w-3 h-3" />
                  <span>Stop</span>
                  <kbd className="font-mono text-[10px] text-on-surface-muted">⌘.</kbd>
                </Button>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={!trusted}
                    onClick={() => void handleRun()}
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
          </header>

          <div
            onKeyDown={(e) => {
              if ((e.shiftKey || e.metaKey) && e.key === "Enter") {
                e.preventDefault();
                void handleRun();
              }
            }}
          >
            <CodeMirror
              value={cell.code}
              onChange={handleCodeChange}
              extensions={[languageExtension]}
              basicSetup={{
                lineNumbers: Boolean(errorBlock),
                foldGutter: false,
                highlightActiveLine: false,
              }}
              className="font-mono text-[13px] leading-[1.6] [&_.cm-editor]:bg-transparent [&_.cm-editor.cm-focused]:outline-none [&_.cm-gutters]:bg-transparent [&_.cm-gutters]:border-0 [&_.cm-gutters]:text-on-surface-muted"
            />
          </div>

          {(outputLines.length > 0 || resultPill) && (
            <div className={stale ? "opacity-75 transition-opacity" : undefined}>
              <VirtualizedOutput lines={outputLines} resultPill={resultPill} />
            </div>
          )}

          {errorBlock && (
            <div className="rounded-[10px] bg-surface-inset border border-divider p-3 flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-on-error-container shrink-0" />
                <span className="font-mono text-xs font-medium text-on-error-container">
                  {errorBlock.title}
                </span>
              </div>
              <pre className="font-mono text-[11px] text-on-surface-variant whitespace-pre-wrap pl-6 leading-relaxed">
                {errorBlock.detail}
              </pre>
              {errorBlock.hint && (
                <div className="rounded-[6px] bg-emerald-container px-3 py-1.5 flex items-center gap-2">
                  <Lightbulb className="w-3.5 h-3.5 text-on-emerald-container shrink-0" />
                  <span className="font-mono text-[11px] text-on-emerald-container">
                    {errorBlock.hint}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
