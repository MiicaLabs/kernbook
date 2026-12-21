import { GitCommitHorizontal } from "lucide-react";
import { useI18n } from "../../i18n";
import { shortOid } from "../../lib/revisions";
import type { Revision } from "../../ports";
import { Badge } from "../../primitives/badge";

/** Where a revision came from when that is worth saying (not for a plain save), and the Git commit that holds it. */
export function RevisionBadges({ revision }: { revision: Revision }) {
  const { t } = useI18n();
  return (
    <>
      {revision.source !== "save" && (
        <Badge variant="outline" data-testid={`revision-source-${revision.id}`} className="h-auto border-divider px-1.5 py-0 text-[11px] font-normal text-on-surface-variant">
          {t(`revisions.source.${revision.source}`)}
        </Badge>
      )}
      {revision.gitCommitOid && (
        <Badge variant="outline" data-testid={`revision-git-${revision.id}`} className="h-auto gap-1 border-divider px-1.5 py-0 font-mono text-[11px] font-normal text-on-surface-variant">
          <GitCommitHorizontal aria-hidden className="size-3" />
          {shortOid(revision.gitCommitOid)}
        </Badge>
      )}
    </>
  );
}
