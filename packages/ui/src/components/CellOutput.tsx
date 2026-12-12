import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { VirtualizedOutput } from "./VirtualizedOutput";

export interface TableResult {
  columns: string[];
  rows: string[][];
  total_rows: number;
  truncated: boolean;
}

const NUMBER = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;

const asTsv = (t: TableResult) =>
  [t.columns, ...t.rows].map((row) => row.join("\t")).join("\n");

function ResultTable({ table, durationMs }: { table: TableResult; durationMs: number | null }) {
  return (
    <div>
      <div className="overflow-auto max-h-[360px] border-l-2 border-emerald bg-surface-inset">
        <table className="w-full border-collapse font-mono text-[13px] leading-relaxed text-on-surface">
          <thead className="sticky top-0 bg-surface-panel">
            <tr>
              {table.columns.map((name, i) => (
                <th
                  key={i}
                  className="px-3 py-1 text-left font-medium text-on-surface-variant whitespace-nowrap border-b border-divider"
                >
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, r) => (
              <tr key={r} className="hover:bg-surface-hover">
                {row.map((value, c) => (
                  <td
                    key={c}
                    className={`px-3 py-0.5 whitespace-nowrap select-text ${
                      value === "NULL"
                        ? "text-on-surface-muted"
                        : NUMBER.test(value)
                          ? "text-right tabular-nums"
                          : ""
                    }`}
                  >
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-3 pt-1 font-mono text-[11px] text-on-surface-muted tabular-nums">
        {table.truncated
          ? `showing ${table.rows.length.toLocaleString()} of ${table.total_rows.toLocaleString()} rows (truncated)`
          : `${table.total_rows.toLocaleString()} ${table.total_rows === 1 ? "row" : "rows"}`}
        {durationMs !== null && ` • ${durationMs} ms`}
      </p>
    </div>
  );
}

const TEXT = "px-3 py-2 font-mono text-[13px] leading-relaxed whitespace-pre-wrap break-words select-text";

/** Result panel under a cell's editor: header, then stdout/result, stderr, error or table. */
export function CellOutput({
  index,
  running,
  durationMs,
  stdout,
  stderr,
  result,
  table,
  error,
  cached = false,
  stale = false,
  onClear,
}: {
  index: number;
  /** While true the output is still streaming in. */
  running: boolean;
  durationMs: number | null;
  stdout: string[];
  stderr: string[];
  result: string | null;
  table: TableResult | null;
  error: { title: string; detail: string } | null;
  /** The output was restored from the last session instead of produced by a run now. */
  cached?: boolean;
  /** The code changed since the output was produced. */
  stale?: boolean;
  onClear: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const failed = error !== null;
  const empty = !running && !failed && !table && stdout.length === 0 && stderr.length === 0 && result === null;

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
    <section aria-label={`Output ${index}`} className="flex flex-col gap-1">
      <header className="flex items-center justify-between gap-3 text-[11px] select-none">
        <div className="flex items-center gap-2">
          <span className="font-mono font-medium text-on-surface-variant">Out [{index}]</span>
          <span
            role="status"
            className={`font-mono tabular-nums ${
              running ? "text-amber" : failed ? "text-on-error-container" : "text-emerald"
            }`}
          >
            {running ? "Running…" : failed ? "Failed" : "✓"}
            {!running && durationMs !== null && ` ${durationMs} ms`}
          </span>
          {cached && !running && (
            <span
              title="Restored from the last run"
              className="px-1.5 rounded-full border border-divider bg-surface-inset text-[10px] text-on-surface-muted"
            >
              {stale ? "Cached · Edited" : "Cached"}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex items-center gap-1 text-on-surface-muted hover:text-on-surface transition-colors"
          >
            {copied ? <Check className="w-3 h-3 text-emerald" /> : <Copy className="w-3 h-3" />}
            <span>Copy</span>
          </button>
          <button
            type="button"
            onClick={onClear}
            className="text-on-surface-muted hover:text-on-surface transition-colors"
          >
            Clear
          </button>
        </div>
      </header>

      {empty ? (
        <p className="font-mono text-[13px] text-on-surface-variant">
          ✓ Executed in {durationMs ?? 0} ms (no output)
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
              {error.detail && (
                <pre className={`${TEXT} text-on-surface-variant pt-1`}>{error.detail}</pre>
              )}
            </div>
          )}
          {table && <ResultTable table={table} durationMs={durationMs} />}
        </div>
      )}
    </section>
  );
}
