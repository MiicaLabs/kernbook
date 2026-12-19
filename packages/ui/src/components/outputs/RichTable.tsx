import { useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useI18n } from "../../i18n";

const ROW_HEIGHT = 24;
const MIN_COL = 120;
const NUMBER = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;

export interface TablePayload {
  columns: string[];
  rows: string[][];
}

/** Parses `{ columns, rows }`, turning every cell into text; null when the payload has another shape. */
export function parseTablePayload(data: string): TablePayload | null {
  try {
    const parsed: unknown = JSON.parse(data);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { columns, rows } = parsed as Record<string, unknown>;
    if (!Array.isArray(columns) || !Array.isArray(rows) || !rows.every(Array.isArray)) return null;
    const text = (v: unknown) => (v === null || v === undefined ? "NULL" : typeof v === "object" ? JSON.stringify(v) : String(v));
    return { columns: columns.map(text), rows: (rows as unknown[][]).map((row) => row.map(text)) };
  } catch {
    return null;
  }
}

/** Table rendered as React text nodes and virtualized by row; no cell value ever reaches `innerHTML`. */
export function RichTable({ table }: { table: TablePayload }) {
  const { t } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: table.rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
    initialRect: { width: 800, height: 360 },
  });
  const columns = table.columns.length;
  const grid = useMemo(
    () => ({ display: "grid", gridTemplateColumns: `repeat(${columns}, minmax(${MIN_COL}px, 1fr))`, minWidth: columns * MIN_COL }),
    [columns],
  );

  return (
    <div
      ref={scrollRef}
      role="table"
      tabIndex={0}
      aria-label={t("rich.table")}
      aria-rowcount={table.rows.length + 1}
      aria-colcount={columns}
      data-testid="rich-output-table"
      className="max-h-[360px] overflow-auto border-l-2 border-emerald bg-surface-inset [font-family:var(--qs-code-font)] text-[13px] leading-relaxed text-on-surface focus-visible:outline-2 focus-visible:outline-ring"
    >
      <div role="rowgroup" className="sticky top-0 z-10 bg-surface-panel">
        <div role="row" style={grid} className="border-b border-divider">
          {table.columns.map((name, c) => (
            <div key={c} role="columnheader" className="truncate px-3 py-1 font-medium text-on-surface-variant" title={name}>
              {name}
            </div>
          ))}
        </div>
      </div>
      <div role="rowgroup" style={{ height: virtualizer.getTotalSize(), position: "relative", minWidth: columns * MIN_COL }}>
        {virtualizer.getVirtualItems().map((item) => (
          <div
            key={item.index}
            role="row"
            aria-rowindex={item.index + 2}
            style={{ ...grid, position: "absolute", top: 0, left: 0, width: "100%", height: ROW_HEIGHT, transform: `translateY(${item.start}px)` }}
            className="hover:bg-surface-hover"
          >
            {table.rows[item.index].map((value, c) => (
              <div
                key={c}
                role="cell"
                title={value}
                className={`truncate px-3 py-0.5 select-text ${
                  value === "NULL" ? "text-on-surface-muted" : NUMBER.test(value) ? "text-right tabular-nums" : ""
                }`}
              >
                {value}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
