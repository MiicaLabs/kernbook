import { useEffect, useMemo, useRef, useState } from "react";
import { CaseSensitive, ChevronDown, ChevronUp, X } from "lucide-react";
import { useI18n } from "../i18n";
import { findMatches, replaceAt, replaceEvery } from "../lib/find-replace";
import { Button } from "../primitives/button";
import { Input } from "../primitives/input";

type SearchCell = { id: string; source: string; readonly?: boolean };

/**
 * Paints every rendered occurrence of `query` in the cells' sources, and the current one more strongly; returns a
 * cleanup. Only the elements marked `data-cell-source` are walked, so a cell's toolbar, chips and output stay unpainted.
 */
export function highlightMatches(query: string, caseSensitive: boolean, currentCell: string | null, nth: number) {
  if (!query || typeof CSS === "undefined" || !("highlights" in CSS)) return () => {};
  const needle = caseSensitive ? query : query.toLowerCase();
  const all: Range[] = [];
  const current: Range[] = [];
  for (const cell of document.querySelectorAll<HTMLElement>("[data-cell-id]")) {
    let seen = 0;
    for (const source of cell.querySelectorAll("[data-cell-source]")) {
      const walker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = caseSensitive ? node.nodeValue ?? "" : (node.nodeValue ?? "").toLowerCase();
        for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) {
          const range = new Range();
          range.setStart(node, i);
          range.setEnd(node, i + needle.length);
          (cell.dataset.cellId === currentCell && seen++ === nth ? current : all).push(range);
        }
      }
    }
  }
  CSS.highlights.set("find-match", new Highlight(...all));
  CSS.highlights.set("find-current", new Highlight(...current));
  return () => {
    CSS.highlights.delete("find-match");
    CSS.highlights.delete("find-current");
  };
}

/**
 * Search, and optionally replace, across every cell of the notebook. Read-only cells are searched but
 * never changed. The current match's cell is scrolled into view.
 */
export function FindReplaceBar({
  cells,
  withReplace,
  onReplace,
  onClose,
}: {
  cells: SearchCell[];
  /** Shows the replace row (⇧⌘H) in addition to the search field (⌘F). */
  withReplace: boolean;
  onReplace: (cellId: string, source: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [current, setCurrent] = useState(0);
  const findRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(() => findMatches(cells, query, caseSensitive), [cells, query, caseSensitive]);
  const at = matches.length ? Math.min(current, matches.length - 1) : -1;
  const match = at >= 0 ? matches[at] : null;
  const editable = (cellId: string) => !cells.find((c) => c.id === cellId)?.readonly;

  useEffect(() => findRef.current?.focus(), [withReplace]);
  useEffect(() => {
    if (match) document.querySelector(`[data-cell-id="${CSS.escape(match.cellId)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [match]);
  useEffect(() => {
    // The nth match of its cell, so the same occurrence is emphasized in the rendered text.
    const nth = match ? matches.slice(0, at).filter((m) => m.cellId === match.cellId).length : -1;
    return highlightMatches(query, caseSensitive, match?.cellId ?? null, nth);
  }, [query, caseSensitive, match, matches, at]);

  const step = (by: number) => matches.length && setCurrent((at + by + matches.length) % matches.length);

  const replaceOne = () => {
    const cell = match && cells.find((c) => c.id === match.cellId);
    if (!cell || cell.readonly) return;
    onReplace(cell.id, replaceAt(cell.source, match.index, query.length, replacement));
  };
  const replaceAll = () => {
    for (const cell of cells) {
      if (cell.readonly) continue;
      const next = replaceEvery(cell.source, query, replacement, caseSensitive);
      if (next !== cell.source) onReplace(cell.id, next);
    }
  };

  return (
    <div
      role="search"
      aria-label={t("find.title")}
      data-testid="find-replace"
      className="panel-unfold mx-auto mb-4 flex max-w-[860px] flex-col gap-2 rounded-card border border-divider bg-surface-panel p-2"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="flex items-center gap-1.5">
        <Input
          ref={findRef}
          value={query}
          aria-label={t("find.find")}
          placeholder={t("find.find")}
          autoComplete="off"
          onChange={(e) => {
            setQuery(e.target.value);
            setCurrent(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              step(e.shiftKey ? -1 : 1);
            }
          }}
          className="h-8 flex-1 text-[13px]"
        />
        <span role="status" className="min-w-16 text-center font-mono text-[11px] tabular-nums text-on-surface-muted">
          {query ? (matches.length ? `${at + 1}/${matches.length}` : t("find.none")) : ""}
        </span>
        <Button variant="ghost" size="icon-sm" aria-label={t("find.caseSensitive")} aria-pressed={caseSensitive} onClick={() => setCaseSensitive(!caseSensitive)} className="aria-pressed:text-primary">
          <CaseSensitive />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={t("find.previous")} disabled={!matches.length} onClick={() => step(-1)}>
          <ChevronUp />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={t("find.next")} disabled={!matches.length} onClick={() => step(1)}>
          <ChevronDown />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={t("common.close")} onClick={onClose}>
          <X />
        </Button>
      </div>
      {withReplace && (
        <div className="flex items-center gap-1.5">
          <Input
            value={replacement}
            aria-label={t("find.replaceWith")}
            placeholder={t("find.replaceWith")}
            autoComplete="off"
            onChange={(e) => setReplacement(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                replaceOne();
              }
            }}
            className="h-8 flex-1 text-[13px]"
          />
          <Button variant="outline" size="sm" disabled={!match || !editable(match.cellId)} onClick={replaceOne}>
            {t("find.replace")}
          </Button>
          <Button variant="outline" size="sm" disabled={!matches.some((m) => editable(m.cellId))} onClick={replaceAll}>
            {t("find.replaceAll")}
          </Button>
        </div>
      )}
    </div>
  );
}
