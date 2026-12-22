import { useI18n } from "../../i18n";
import { fullDate, relativeTime, revisionLabel } from "../../lib/revisions";
import { cn } from "../../lib/utils";
import type { Revision } from "../../ports";
import { Badge } from "../../kit";
import { RevisionBadges } from "./RevisionBadges";

export function RevisionItem({
  revision,
  head,
  selected,
  onSelect,
}: {
  revision: Revision;
  head: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t, locale } = useI18n();
  return (
    <li>
      <button
        type="button"
        data-testid={`revision-item-${revision.id}`}
        aria-current={selected}
        onClick={onSelect}
        className={cn(
          "flex w-full flex-col gap-0.5 rounded-md border border-transparent px-3 py-2 text-left transition-colors hover:bg-surface-hover",
          selected && "border-divider bg-surface-card hover:bg-surface-card",
        )}
      >
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate type-body font-medium text-on-surface">{revisionLabel(revision, t)}</span>
          {head && (
            <Badge variant="secondary" size="sm" className="font-normal">
              {t("revisions.current")}
            </Badge>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-1.5 type-caption text-on-surface-muted">
          <time title={fullDate(revision.createdAt, locale)}>{relativeTime(revision.createdAt, locale)}</time>
          <RevisionBadges revision={revision} />
        </span>
      </button>
    </li>
  );
}
