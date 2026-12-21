import { GitCommitHorizontal } from "lucide-react";
import { useMemo } from "react";
import { useI18n } from "../i18n";
import { revisionLabel, revisionTree, shortOid } from "../lib/revisions";
import { cn } from "../lib/utils";
import type { Revision } from "../ports";
import { Badge } from "../primitives/badge";

export interface HistoryPanelProps {
  revisions: Revision[];
  /** Opens the revision in the history page. */
  onOpen: (revisionId: number) => void;
}

/** The notebook's revisions as a family tree: the current line first, the branches a restore left one step in. */
export function HistoryPanel({ revisions, onOpen }: HistoryPanelProps) {
  const { t, locale } = useI18n();
  const tree = useMemo(() => revisionTree(revisions), [revisions]);
  if (tree.length === 0) {
    return (
      <p data-testid="history-empty" className="text-[13px] text-on-surface-muted">
        {t("history.empty")}
      </p>
    );
  }
  const date = (ts: number) => new Date(ts * 1000).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <ol data-testid="history-tree" className="flex flex-col gap-1">
      {tree.map(({ revision, depth, head }) => (
        <li key={revision.id} style={{ paddingInlineStart: `${depth * 14}px` }}>
          <button
            type="button"
            data-testid={`history-item-${revision.id}`}
            data-depth={depth}
            onClick={() => onOpen(revision.id)}
            className={cn(
              "flex w-full flex-col gap-0.5 rounded-[10px] border border-divider bg-surface-card px-3 py-2 text-left transition-colors hover:bg-surface-hover",
              depth > 0 && "border-dashed",
            )}
          >
            <span className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-on-surface">{revisionLabel(revision, t)}</span>
              {head && (
                <Badge variant="secondary" className="h-auto px-1.5 py-0 text-[11px] font-normal">
                  {t("revisions.current")}
                </Badge>
              )}
            </span>
            <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-on-surface-muted">
              {date(revision.createdAt)}
              {revision.source === "restore" && <span>{t("revisions.source.restore")}</span>}
              {revision.gitCommitOid && (
                <span className="inline-flex items-center gap-0.5 font-mono">
                  <GitCommitHorizontal aria-hidden className="size-3" />
                  {shortOid(revision.gitCommitOid)}
                </span>
              )}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}
