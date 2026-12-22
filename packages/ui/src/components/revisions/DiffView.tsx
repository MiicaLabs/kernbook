import { useMemo, useState } from "react";
import { useI18n } from "../../i18n";
import { cn } from "../../lib/utils";
import { diffLines, foldUnchanged, sideBySide, type DiffRow, type Folded, type Segment } from "../../lib/diff";
import { Button } from "../../primitives/button";

export type DiffMode = "split" | "unified";

const ROW_TONE = {
  same: "",
  add: "bg-emerald-container/60 text-on-emerald-container",
  del: "bg-error-container/60 text-on-error-container",
} as const;

const WORD_TONE = {
  add: "rounded-[3px] bg-emerald/30",
  del: "rounded-[3px] bg-on-error-container/25",
} as const;

const SIGN = { same: " ", add: "+", del: "-" } as const;

function Text({ row }: { row: DiffRow }) {
  if (row.kind === "same" || !row.segments) return <>{row.text === "" ? " " : row.text}</>;
  const tone = WORD_TONE[row.kind];
  return (
    <>
      {row.segments.map((segment: Segment, i) => (
        <span key={i} className={cn(segment.changed && tone)}>
          {segment.text}
        </span>
      ))}
    </>
  );
}

function Line({ row, no, sign = true }: { row?: DiffRow; no?: number; sign?: boolean }) {
  if (!row) return <div aria-hidden className="bg-surface-inset/40" />;
  return (
    <div data-kind={row.kind} className={cn("flex min-w-0 gap-2 px-2", ROW_TONE[row.kind])}>
      <span aria-hidden className="w-9 shrink-0 select-none text-right text-on-surface-muted tabular-nums">
        {no ?? ""}
      </span>
      {sign && (
        <span aria-hidden className="w-3 shrink-0 select-none text-on-surface-muted">
          {SIGN[row.kind]}
        </span>
      )}
      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">
        <Text row={row} />
      </span>
    </div>
  );
}

function FoldBar({ hidden, onExpand }: { hidden: number; onExpand: () => void }) {
  const { t } = useI18n();
  return (
    <Button
      variant="ghost"
      size="xs"
      onClick={onExpand}
      data-testid="diff-fold"
      className="h-6 w-full justify-center rounded-none bg-surface-inset text-[11px] text-on-surface-variant"
    >
      {t(hidden === 1 ? "revisions.diff.hiddenOne" : "revisions.diff.hiddenMany", { n: hidden })}
    </Button>
  );
}

/** The difference between two texts: side by side or in one column, long unchanged stretches folded. */
export function DiffView({ oldText, newText, mode }: { oldText: string; newText: string; mode: DiffMode }) {
  const { t } = useI18n();
  const rows = useMemo(() => diffLines(oldText, newText), [oldText, newText]);
  const folded = useMemo(() => foldUnchanged(rows), [rows]);
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const identical = rows.every((r) => r.kind === "same");
  if (identical) {
    return (
      <p data-testid="revision-diff-empty" className="px-1 text-[13px] text-on-surface-muted">
        {t("revisions.diff.identical")}
      </p>
    );
  }
  const expand = (index: number) => setOpen((s) => new Set(s).add(index));
  const flat = (entry: Folded, index: number): DiffRow[] =>
    entry.type === "row" ? [entry.row] : open.has(index) ? entry.rows : [];
  return (
    <div
      data-testid="revision-diff"
      data-mode={mode}
      className="overflow-hidden rounded-card border border-divider bg-surface-card font-mono text-[12px] leading-5"
    >
      {folded.map((entry, index) => {
        if (entry.type === "fold" && !open.has(index)) {
          return <FoldBar key={index} hidden={entry.hidden} onExpand={() => expand(index)} />;
        }
        const group = flat(entry, index);
        if (mode === "unified") {
          return group.map((row, k) => <Line key={`${index}-${k}`} row={row} no={row.newNo ?? row.oldNo} />);
        }
        return sideBySide(group).map((pair, k) => (
          <div key={`${index}-${k}`} className="grid grid-cols-2 divide-x divide-divider">
            <Line row={pair.left} no={pair.left?.oldNo} sign={false} />
            <Line row={pair.right} no={pair.right?.newNo} sign={false} />
          </div>
        ));
      })}
    </div>
  );
}
