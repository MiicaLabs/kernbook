import { RotateCcw } from "lucide-react";
import { useI18n } from "../../i18n";
import type { Revision } from "../../ports";
import { Button } from "../../kit";
import { RevisionBadges } from "./RevisionBadges";
import { RevisionTitle } from "./RevisionTitle";

/** The selected revision's name, badges and line counts, and the button that makes the file hold it. */
export function RevisionDetailHeader({
  selected,
  path,
  stats,
  busy,
  identicalToFile,
  onRenamed,
  onUse,
}: {
  selected: Revision;
  path: string;
  stats: { added: number; removed: number } | null;
  busy: boolean;
  identicalToFile: boolean;
  onRenamed: () => void;
  onUse: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <RevisionTitle key={selected.id} revision={selected} path={path} onRenamed={onRenamed} />
        <span className="flex flex-wrap items-center gap-1.5 type-label text-on-surface-variant">
          <RevisionBadges revision={selected} />
          {stats && (
            <span data-testid="revision-stats" className="font-mono">
              <span className="text-emerald">+{stats.added}</span> <span className="text-on-error-container">−{stats.removed}</span>
            </span>
          )}
        </span>
      </div>
      <Button
        size="pill"
        disabled={busy || identicalToFile}
        data-testid="revision-use"
        title={identicalToFile ? t("revisions.alreadyCurrent") : undefined}
        onClick={onUse}
      >
        <RotateCcw className="size-3.5" aria-hidden />
        {t("revisions.use")}
      </Button>
    </div>
  );
}
