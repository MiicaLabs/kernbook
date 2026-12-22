import { useEffect, useRef, useState, type ComponentProps } from "react";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import { RuntimeMissingError, type CachedCellOutput, type ExecutionEvent, type MissingRuntime } from "../../ports";
import type { CellOutput, TableResult } from "../CellOutput";
import { richFromDisplayData, type RichOutputEvent } from "../outputs/RichOutput";
import { kernelNameFor, LANGUAGE_META, type CellModel } from "./languages";
import { isInterrupt, OUTPUT_LINE_LIMIT, stripAnsi } from "./run-output";

export type CellError = ComponentProps<typeof CellOutput>["error"];

export interface CellRunOptions {
  notebookPath: string;
  cellIndex: number;
  cached?: CachedCellOutput;
  cell: CellModel;
  trusted: boolean;
  onRunEnd?: (ok: boolean) => void;
  registerRun?: (id: string, run: (() => Promise<boolean>) | null) => void;
  onSetUpRuntime?: (language: MissingRuntime) => void;
}

/** One cell's run: the streamed output, the timer, the cached run restored on open, Stop, Clear and the host's run handle. */
export function useCellRun({ notebookPath, cellIndex, cached, cell, trusted, onRunEnd, registerRun, onSetUpRuntime }: CellRunOptions) {
  const transport = useTransport();
  const { t } = useI18n();
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [stale, setStale] = useState(false);
  const [outputLines, setOutputLines] = useState<string[]>([]);
  const [stderrLines, setStderrLines] = useState<string[]>([]);
  const [resultText, setResultText] = useState<string | null>(null);
  const [table, setTable] = useState<TableResult | null>(null);
  const [richOutputs, setRichOutputs] = useState<RichOutputEvent[]>([]);
  const [errorBlock, setErrorBlock] = useState<CellError>(null);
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
      setLines((prev) => prev.concat(incoming).slice(-OUTPUT_LINE_LIMIT));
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

  const run = async (): Promise<boolean> => {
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
  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    registerRun?.(cell.id, () => runRef.current());
    return () => registerRun?.(cell.id, null);
  }, [registerRun, cell.id]);

  const stop = () => {
    stopped.current = true;
    void transport.interruptKernel();
  };

  // A finished run (even one without output) keeps its panel until Clear.
  const hasRun = durationMs !== null || errorBlock !== null;
  /** The code changed since the shown run. */
  const markEdited = () => {
    if (hasRun) setStale(true);
  };

  return {
    running,
    elapsedMs,
    durationMs,
    stale,
    outputLines,
    stderrLines,
    resultText,
    table,
    richOutputs,
    errorBlock,
    fromCache,
    hasRun,
    run,
    runRef,
    stop,
    clearOutput,
    markEdited,
  };
}
