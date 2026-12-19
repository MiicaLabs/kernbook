import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Check, Copy, Filter, ChevronsUpDown } from "lucide-react";
import { useI18n } from "../i18n";
import { Button } from "../primitives/button";
import { Input } from "../primitives/input";

/** Scrollable, filterable list for long outputs (more than 100 lines). */
export function VirtualizedOutput({ lines }: { lines: string[] }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const parentRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    if (!query.trim()) return lines;
    const lower = query.toLowerCase();
    return lines.filter((line) => line.toLowerCase().includes(lower));
  }, [lines, query]);

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 20,
    overscan: 20,
  });

  const handleCopy = async () => {
    await navigator.clipboard.writeText(filtered.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1400);
  };

  return (
    <div className="bg-surface-inset overflow-hidden relative">
      <div className="px-3 py-1.5 border-b border-divider bg-surface-panel flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <Filter className="w-3.5 h-3.5 text-on-surface-muted shrink-0" />
          <Input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("output.filterLines", { count: lines.length.toLocaleString() })}
            aria-label={t("output.filterLabel")}
            className="h-auto rounded-none border-0 bg-transparent p-0 font-mono text-[11px] text-on-surface placeholder:text-on-surface-muted focus-visible:ring-0 dark:bg-transparent md:text-[11px]"
          />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono text-[11px] text-on-surface-muted tabular-nums">
            {filtered.length.toLocaleString()} / {lines.length.toLocaleString()}
          </span>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void handleCopy()}
            aria-label={t("output.copyAll")}
            className="w-6 h-6 rounded-full text-on-surface-variant hover:text-on-surface"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald" /> : <Copy className="w-3.5 h-3.5" />}
          </Button>
        </div>
      </div>

      <div
        ref={parentRef}
        className="overflow-y-auto px-3 py-2 font-mono text-[11px] text-on-surface-variant tabular-nums"
        style={{ height: expanded ? 420 : 150 }}
      >
        <div
          style={{
            height: `${virtualizer.getTotalSize()}px`,
            width: "100%",
            position: "relative",
          }}
        >
          {virtualizer.getVirtualItems().map((item) => (
            <div
              key={item.key}
              className="truncate leading-5"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${item.start}px)`,
              }}
            >
              {filtered[item.index]}
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-divider/60 bg-surface-inset/90 py-2 px-3 flex justify-center">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setExpanded((v) => !v)}
          className="h-7 rounded-full bg-surface-panel border-divider text-on-surface text-[11px] gap-1.5"
        >
          <ChevronsUpDown className="w-3.5 h-3.5 text-primary" />
          <span>
            {expanded
              ? t("output.collapse")
              : t("output.expandFull", { count: filtered.length.toLocaleString() })}
          </span>
        </Button>
      </div>
    </div>
  );
}
