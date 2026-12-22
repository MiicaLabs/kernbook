import { GitCommitHorizontal, RotateCcw } from "lucide-react";
import { useMemo } from "react";
import { useI18n } from "../i18n";
import { fullDate, relativeTime, revisionLabel, revisionTree, shortOid } from "../lib/revisions";
import { cn } from "../lib/utils";
import type { Revision } from "../ports";

export interface HistoryPanelProps {
  revisions: Revision[];
  /** Opens the revision in the history page. */
  onOpen: (revisionId: number) => void;
}

/** Step of indentation for a branch a restore left behind, in px. */
const BRANCH_INDENT = 12;

/**
 * The notebook's revisions as a timeline, newest on top. The line the notebook is on runs down the left; the
 * revisions a restore left behind sit one step in, on a dashed line.
 */
export function HistoryPanel({ revisions, onOpen }: HistoryPanelProps) {
  const { t, locale } = useI18n();
  const tree = useMemo(() => revisionTree(revisions), [revisions]);
  if (tree.length === 0) {
    return (
      <p data-testid="history-empty" className="text-[12px] text-on-surface-muted">
        {t("history.empty")}
      </p>
    );
  }
  return (
    <ol data-testid="history-tree" className="flex flex-col">
      {tree.map(({ revision, depth, head }, index) => {
        const last = index === tree.length - 1;
        return (
          <li key={revision.id} className="relative" style={{ paddingInlineStart: depth * BRANCH_INDENT }}>
            {/* The rail: it runs from this dot down to the next revision. */}
            {!last && (
              <span
                aria-hidden
                className={cn("absolute top-4 bottom-0 w-px bg-divider", depth > 0 && "bg-transparent border-l border-dashed border-divider")}
                style={{ insetInlineStart: depth * BRANCH_INDENT + 11 }}
              />
            )}
            <button
              type="button"
              data-testid={`history-item-${revision.id}`}
              data-depth={depth}
              onClick={() => onOpen(revision.id)}
              className="group/item relative flex w-full items-start gap-2.5 rounded-md py-1.5 pr-2 pl-1.5 text-left transition-colors hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none"
            >
              <span
                aria-hidden
                className={cn(
                  "relative z-10 mt-1 size-2.5 shrink-0 rounded-full border-2",
                  head ? "border-primary bg-primary" : "border-outline bg-surface-panel group-hover/item:border-primary",
                )}
              />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={cn("truncate text-[12.5px] text-on-surface", head && "font-medium")}>{revisionLabel(revision, t)}</span>
                <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-on-surface-muted">
                  <time dateTime={new Date(revision.createdAt * 1000).toISOString()} title={fullDate(revision.createdAt, locale)} className="shrink-0">
                    {head ? t("revisions.current") : relativeTime(revision.createdAt, locale)}
                  </time>
                  {revision.source === "restore" && (
                    <span className="inline-flex shrink-0 items-center gap-0.5" title={t("revisions.source.restore")}>
                      <RotateCcw aria-hidden className="size-3" />
                      <span className="sr-only">{t("revisions.source.restore")}</span>
                    </span>
                  )}
                  {revision.gitCommitOid && (
                    <span className="inline-flex min-w-0 items-center gap-0.5 truncate font-mono">
                      <GitCommitHorizontal aria-hidden className="size-3" />
                      {shortOid(revision.gitCommitOid)}
                    </span>
                  )}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
