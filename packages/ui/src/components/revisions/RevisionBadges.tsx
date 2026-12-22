import { GitCommitHorizontal } from "lucide-react";
import { useI18n } from "../../i18n";
import { shortOid } from "../../lib/revisions";
import type { Revision } from "../../ports";
import { Badge } from "../../kit";

/** Where a revision came from when that is worth saying (not for a plain save), and the Git commit that holds it. */
export function RevisionBadges({ revision }: { revision: Revision }) {
  const { t } = useI18n();
  return (
    <>
      {revision.source !== "save" && (
        <Badge variant="outline" size="sm" data-testid={`revision-source-${revision.id}`} className="border-divider font-normal text-on-surface-variant">
          {t(`revisions.source.${revision.source}`)}
        </Badge>
      )}
      {revision.gitCommitOid && (
        <Badge variant="outline" size="sm" data-testid={`revision-git-${revision.id}`} className="gap-1 border-divider font-mono font-normal text-on-surface-variant">
          <GitCommitHorizontal aria-hidden className="size-3" />
          {shortOid(revision.gitCommitOid)}
        </Badge>
      )}
    </>
  );
}
