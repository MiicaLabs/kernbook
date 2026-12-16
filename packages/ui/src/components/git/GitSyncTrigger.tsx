import { GitBranch } from "lucide-react";
import { useI18n } from "../../i18n";
import type { GitPullStrategy, KernbookTransport } from "../../ports";
import { Popover, PopoverContent, PopoverTrigger } from "../../primitives/popover";
import { useTransport } from "../../context/transport-context";
import { GitSyncPanel } from "./GitSyncPanel";
import { changedCount, useGitStatus } from "./use-git-status";

/** The branch and the changed/ahead/behind counts in one pill; it opens the sync panel. */
export function GitSyncTrigger({ transport: given, strategy }: { transport?: KernbookTransport; strategy: GitPullStrategy }) {
  const fromContext = useTransport();
  const transport = given ?? fromContext;
  const { t } = useI18n();
  const { status, refresh } = useGitStatus(transport);
  const repo = status?.is_repo ? status : null;
  const changed = repo ? changedCount(repo) : 0;

  return (
    <Popover onOpenChange={(open) => open && void refresh()}>
      <PopoverTrigger
        data-testid="git-sync-trigger"
        aria-label={t("git.trigger")}
        render={
          <button
            type="button"
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-divider bg-surface-inset px-2.5 text-[11px] text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
          />
        }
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
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] bg-surface-panel p-3 text-on-surface">
        <GitSyncPanel transport={transport} strategy={strategy} onChanged={() => void refresh()} />
      </PopoverContent>
    </Popover>
  );
}
