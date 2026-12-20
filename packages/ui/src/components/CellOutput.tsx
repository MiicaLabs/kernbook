import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy } from "lucide-react";
import { useI18n } from "../i18n";
import { foldBacktrace } from "../lib/backtrace";
import { Badge } from "../primitives/badge";
import { Button } from "../primitives/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../primitives/table";
import { RichOutput, type RichOutputEvent } from "./outputs/RichOutput";
import { VirtualizedOutput } from "./VirtualizedOutput";

export interface TableResult {
  columns: string[];
  rows: string[][];
  total_rows: number;
  truncated: boolean;
}

/** A run time as the status line shows it: `0.14 s`. */
export const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

const NUMBER = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;

const asTsv = (t: TableResult) =>
  [t.columns, ...t.rows].map((row) => row.join("\t")).join("\n");

function ResultTable({ table, durationMs }: { table: TableResult; durationMs: number | null }) {
  const { t } = useI18n();
  return (
    <div>
      <div className="overflow-auto max-h-[360px] border-l-2 border-emerald bg-surface-inset [&_[data-slot=table-container]]:overflow-visible">
        <Table className="border-collapse [font-family:var(--qs-code-font)] text-[13px] leading-relaxed text-on-surface">
          <TableHeader className="sticky top-0 bg-surface-panel">
            <TableRow className="border-0 hover:bg-transparent">
              {table.columns.map((name, i) => (
                <TableHead
                  key={i}
                  className="h-auto px-3 py-1 font-medium text-on-surface-variant border-b border-divider"
                >
                  {name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.rows.map((row, r) => (
              <TableRow key={r} className="border-0 hover:bg-surface-hover">
                {row.map((value, c) => (
                  <TableCell
                    key={c}
                    className={`px-3 py-0.5 select-text ${
                      value === "NULL"
                        ? "text-on-surface-muted"
                        : NUMBER.test(value)
                          ? "text-right tabular-nums"
                          : ""
                    }`}
                  >
                    {value}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <p className="px-3 pt-1 font-mono text-[11px] text-on-surface-muted tabular-nums">
        {table.truncated
          ? t("output.rowsTruncated", { shown: table.rows.length.toLocaleString(), total: table.total_rows.toLocaleString() })
          : table.total_rows === 1
            ? t("output.row")
            : t("output.rows", { count: table.total_rows.toLocaleString() })}
        {durationMs !== null && ` • ${seconds(durationMs)}`}
      </p>
    </div>
  );
}

const TEXT = "px-3 py-2 [font-family:var(--qs-code-font)] text-[13px] leading-relaxed whitespace-pre-wrap break-words select-text";

/** Result panel under a cell's editor: header, then stdout/result, stderr, error or table. */
export function CellOutput({
  running,
  durationMs,
  stdout,
  stderr,
  result,
  table,
  rich = [],
  trusted = true,
  error,
  cached = false,
  stale = false,
  onClear,
}: {
  /** While true the output is still streaming in. */
  running: boolean;
  durationMs: number | null;
  stdout: string[];
  stderr: string[];
  result: string | null;
  table: TableResult | null;
  /** Rich MIME outputs; each one is sanitized when rendered. */
  rich?: RichOutputEvent[];
  /** Whether the workspace is trusted; cached HTML stays behind a click-to-preview banner when it is not. */
  trusted?: boolean;
  error: {
    title: string;
    detail: string;
    interrupted?: boolean;
    /** Button under the message that starts the setup the failed run was waiting for. */
    setUp?: { label: string; onClick: () => void };
  } | null;
  /** The output was restored from the last session instead of produced by a run now. */
  cached?: boolean;
  /** The code changed since the output was produced. */
  stale?: boolean;
  onClear: () => void;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [showFullTrace, setShowFullTrace] = useState(false);
  const [folded, setFolded] = useState(false);
  const failed = error !== null;
  const interrupted = error?.interrupted === true;
  // Rust panic backtraces open on the cell's own frames; the rest is one click away.
  const backtrace = error?.detail ? foldBacktrace(error.detail) : null;
  const empty = !running && !failed && !table && rich.length === 0 && stdout.length === 0 && stderr.length === 0 && result === null;

  const copy = async () => {
    const text = table
      ? asTsv(table)
      : [...stdout, result, ...stderr, error && `${error.title}\n${error.detail}`]
          .filter(Boolean)
          .join("\n");
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <section data-cell-output aria-label={t("output.title")} className="flex flex-col gap-1">
      <header className="flex items-center justify-between gap-3 text-[11px] select-none">
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-expanded={!folded}
            aria-label={folded ? t("output.unfold") : t("output.fold")}
            onClick={() => setFolded(!folded)}
            className="-ml-1 text-on-surface-muted hover:text-on-surface"
          >
            <ChevronDown className={`transition-transform duration-150 ${folded ? "-rotate-90" : ""}`} />
          </Button>
          <span className="font-mono font-medium text-on-surface-variant">{t("output.title")}</span>
          <span
            role="status"
            className={`font-mono tabular-nums ${
              running || interrupted
                ? "text-amber"
                : failed
                  ? "text-on-error-container"
                  : "text-emerald"
            }`}
          >
            {running ? t("output.running") : interrupted ? t("output.interrupted") : failed ? t("output.failed") : "✓"}
            {!running && durationMs !== null && ` ${seconds(durationMs)}`}
          </span>
          {cached && !running && (
            <Badge
              variant="outline"
              title={t("output.restored")}
              className="h-auto px-1.5 py-0 border-divider bg-surface-inset text-[10px] font-normal text-on-surface-muted"
            >
              {stale ? t("output.cachedEdited") : t("output.cached")}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="xs"
            onClick={() => void copy()}
            className="h-auto gap-1 px-1 text-[11px] text-on-surface-muted hover:text-on-surface"
          >
            {copied ? <Check className="text-emerald" /> : <Copy />}
            <span>{t("output.copy")}</span>
          </Button>
          <Button
            variant="ghost"
            size="xs"
            onClick={onClear}
            className="h-auto px-1 text-[11px] text-on-surface-muted hover:text-on-surface"
          >
            {t("output.clear")}
          </Button>
        </div>
      </header>

      {folded ? null : empty ? (
        <p className="font-mono text-[13px] text-on-surface-variant">
          {t("output.executedNoOutput", { ms: durationMs ?? 0 })}
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          {(stdout.length > 0 || result !== null) &&
            (stdout.length > 100 ? (
              <div className="border-l-2 border-emerald">
                <VirtualizedOutput lines={stdout} />
                {result !== null && <pre className={`${TEXT} text-on-surface`}>{result}</pre>}
              </div>
            ) : (
              <pre className={`${TEXT} text-on-surface bg-surface-inset border-l-2 border-emerald`}>
                {[...stdout, result].filter((l) => l !== null).join("\n")}
              </pre>
            ))}
          {stderr.length > 0 && (
            <pre className={`${TEXT} text-on-error-container bg-error-container/30 border-l-2 border-error`}>
              {stderr.join("\n")}
            </pre>
          )}
          {error && (
            <div className="bg-error-container/30 border-l-2 border-error">
              <pre className={`${TEXT} font-medium text-on-error-container pb-0`}>{error.title}</pre>
              {error.setUp && (
                <Button
                  variant="outline"
                  size="xs"
                  onClick={error.setUp.onClick}
                  className="mx-3 mb-2 mt-1 border-divider bg-surface-panel text-on-surface"
                >
                  {error.setUp.label}
                </Button>
              )}
              {error.detail && (
                <>
                  <pre className={`${TEXT} text-on-surface-variant pt-1`}>
                    {backtrace && !showFullTrace ? backtrace.folded : error.detail}
                  </pre>
                  {backtrace && (
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-expanded={showFullTrace}
                      onClick={() => setShowFullTrace(!showFullTrace)}
                      className="mx-3 mb-2 h-auto gap-1 px-1 text-[11px] text-on-surface-muted hover:text-on-surface"
                    >
                      {showFullTrace ? <ChevronDown /> : <ChevronRight />}
                      <span>
                        {showFullTrace
                          ? t("output.hideFrames")
                          : backtrace.hiddenFrames === 1
                            ? t("output.showTraceOne")
                            : t("output.showTrace", { count: backtrace.hiddenFrames })}
                      </span>
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
          {table && <ResultTable table={table} durationMs={durationMs} />}
          {rich.map((output, i) => (
            <RichOutput key={i} output={output} trusted={trusted} />
          ))}
        </div>
      )}
    </section>
  );
}
