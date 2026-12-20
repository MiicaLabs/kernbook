import { useEffect } from "react";
import { GitBranch } from "lucide-react";
import { useI18n } from "../../i18n";
import { Button } from "../../primitives/button";
import type { KernbookTransport } from "../../ports";
import { useTransport } from "../../context/transport-context";
import { changedCount, useGitStatus } from "./use-git-status";

/** The branch and the changed/ahead/behind counts in one pill; it opens the Git page. */
export function GitSyncTrigger({ transport: given, onOpen, active, refreshKey }: {
  transport?: KernbookTransport;
  onOpen: () => void;
  /** The Git page is showing. */
  active?: boolean;
  /** Changes when the repository changed elsewhere, so the counts are read again. */
  refreshKey?: number;
}) {
  const fromContext = useTransport();
  const transport = given ?? fromContext;
  const { t } = useI18n();
  const { status, refresh } = useGitStatus(transport);
  const repo = status?.is_repo ? status : null;
  const changed = repo ? changedCount(repo) : 0;

  useEffect(() => {
    if (refreshKey) void refresh();
  }, [refreshKey, refresh]);

  return (
    <Button
      variant="outline"
      size="sm"
      data-testid="git-sync-trigger"
      aria-label={t("git.trigger")}
      aria-current={active ? "page" : undefined}
      onClick={() => {
        void refresh();
        onOpen();
      }}
      className="h-7 gap-1.5 rounded-full border-divider bg-surface-inset px-2.5 text-[11px] font-normal text-on-surface-variant hover:bg-surface-hover hover:text-on-surface aria-[current=page]:border-primary aria-[current=page]:text-primary"
    >
        <GitBranch aria-hidden className="size-3.5" />
        <span>{repo ? (repo.branch ?? t("git.detached")) : t("git.triggerNoRepo")}</span>
        {repo && (changed > 0 || repo.ahead > 0 || repo.behind > 0) && (
          <span data-testid="git-sync-pill" className="inline-flex items-center gap-1 tabular-nums text-on-surface">
            {changed > 0 && <span title={t(changed === 1 ? "git.changedOne" : "git.changedFiles", { count: changed })}>●{changed}</span>}
            {repo.ahead > 0 && <span title={t("git.ahead", { count: repo.ahead })}>↑{repo.ahead}</span>}
            {repo.behind > 0 && <span title={t("git.behind", { count: repo.behind })}>↓{repo.behind}</span>}
          </span>
        )}
    </Button>
  );
}
