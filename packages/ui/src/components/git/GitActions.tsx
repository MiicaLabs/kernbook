import { AlertTriangle, ArrowDown, ArrowUp, Check, GitBranch } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import type { GitPullStrategy, GitSyncResult } from "../../ports";
import { Button } from "../../primitives/button";
import { Input } from "../../primitives/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../primitives/popover";
import { Spinner } from "../../primitives/spinner";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../../primitives/tooltip";
import { PAGE_BUTTON } from "../RuntimeRow";
import { changedCount, useGitStatus } from "./use-git-status";

type Busy = "pull" | "push" | "abort" | "init" | null;

/** A button that explains itself in a tooltip, also while disabled (the tooltip sits on a wrapper then). */
function Explained({ tip, children }: { tip: string | null; children: React.ReactElement }) {
  if (!tip) return children;
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="inline-flex" tabIndex={0} />}>{children}</TooltipTrigger>
      <TooltipContent side="bottom">{tip}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Sync in two buttons, Get updates and Publish; branches stay out of sight. Changed files are committed as part of Publish, with one message.
 * The remaining states (no repository, a conflict) show only what is needed to get out of them.
 */
export function GitActions({
  strategy,
  defaultMessage,
  onChanged,
}: {
  strategy: GitPullStrategy;
  /** What the commit message starts as. */
  defaultMessage: string;
  onChanged: () => void;
}) {
  const transport = useTransport();
  const { t } = useI18n();
  const { status, refresh } = useGitStatus(transport);
  const [busy, setBusy] = useState<Busy>(null);
  const [publishing, setPublishing] = useState(false);
  const [message, setMessage] = useState(defaultMessage);

  if (!status) return null;

  const after = async () => {
    setBusy(null);
    await refresh();
    onChanged();
  };

  const report = (result: GitSyncResult, ok: "git.pulled" | "git.pushed" | "git.aborted") => {
    if (result.ok) toast.success(t(ok));
    else if (result.error)
      toast.error(result.error.kind === "other" ? t("git.error.other", { message: result.error.message }) : t(`git.error.${result.error.kind}`));
  };

  const run = async (kind: NonNullable<Busy>, action: () => Promise<void>) => {
    setBusy(kind);
    try {
      await action();
    } catch (err) {
      toast.error(String(err));
    } finally {
      await after();
    }
  };

  if (!status.is_repo) {
    return (
      <Button
        variant="outline"
        size="sm"
        data-testid="git-init"
        disabled={busy !== null}
        onClick={() => void run("init", async () => void (await transport.gitInit()))}
        className={PAGE_BUTTON}
      >
        <GitBranch aria-hidden className="size-3.5" />
        {t("git.init")}
      </Button>
    );
  }

  const changes = changedCount(status);
  const noRemote = status.remote_url === null;
  const blocked = status.has_conflicts || busy !== null;
  const pull = () => run("pull", async () => report(await transport.gitPull(strategy), "git.pulled"));
  const push = () => run("push", async () => report(await transport.gitPush(), "git.pushed"));
  const commitAndPush = (text: string) =>
    run("push", async () => {
      await transport.gitCommit(text);
      setMessage(defaultMessage);
      if (!noRemote) report(await transport.gitPush(), "git.pushed");
      else toast.success(t("git.committedOnly"));
    });
  const noRemoteTip = noRemote ? t("git.noRemoteHint") : null;

  return (
    <TooltipProvider delay={300}>
      <div data-testid="git-actions" className="flex flex-wrap items-center gap-2">
        {status.has_conflicts && (
          <div role="alert" data-testid="git-conflict" className="flex items-center gap-2 rounded-full bg-amber-container py-1 pr-1 pl-3 text-[12px] text-on-amber-container">
            <AlertTriangle aria-hidden className="size-3.5" />
            {t("git.conflictShort")}
            <Button size="xs" variant="outline" data-testid="git-abort" disabled={busy !== null} onClick={() => void run("abort", async () => report(await transport.gitAbortSync(), "git.aborted"))} className="h-6 rounded-full border-divider bg-surface-panel text-[11px]">
              {t("git.abort")}
            </Button>
          </div>
        )}

        <Explained tip={noRemoteTip}>
          <Button variant="outline" size="sm" data-testid="git-pull" disabled={blocked || noRemote} onClick={() => void pull()} className={PAGE_BUTTON}>
            {busy === "pull" ? <Spinner className="size-3.5" aria-hidden /> : <ArrowDown aria-hidden className="size-3.5" />}
            {t("git.pull")}
            {status.behind > 0 && <span className="tabular-nums text-primary">{status.behind}</span>}
          </Button>
        </Explained>

        {changes > 0 ? (
          <Popover open={publishing} onOpenChange={setPublishing}>
            <PopoverTrigger
              disabled={blocked}
              render={<Button size="sm" data-testid="git-push" className="h-8 gap-1.5 rounded-full px-3.5 text-[12px]" />}
            >
              {busy === "push" ? <Spinner className="size-3.5" aria-hidden /> : <ArrowUp aria-hidden className="size-3.5" />}
              {noRemote ? t("git.commit") : t("git.commitAndPush")}
              <span className="tabular-nums opacity-80">{changes}</span>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 gap-2 p-3">
              <form
                data-testid="git-publish-form"
                className="flex flex-col gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = message.trim();
                  if (!text) return;
                  setPublishing(false);
                  void commitAndPush(text);
                }}
              >
                <p className="text-[12px] text-on-surface-variant">
                  {changes === 1 ? t("git.changedOne") : t("git.changedFiles", { count: changes })}
                </p>
                <Input
                  autoFocus
                  data-testid="git-commit-message"
                  aria-label={t("git.commitMessage")}
                  placeholder={t("git.commitPlaceholder")}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="h-8 text-[13px]"
                />
                <Button type="submit" size="sm" data-testid="git-commit" disabled={message.trim() === ""} className="h-8 rounded-full text-[12px]">
                  <Check aria-hidden className="size-3.5" />
                  {noRemote ? t("git.commit") : t("git.commitAndPush")}
                </Button>
              </form>
            </PopoverContent>
          </Popover>
        ) : (
          <Explained tip={noRemoteTip ?? (status.ahead === 0 ? t("git.upToDate") : null)}>
            <Button variant="outline" size="sm" data-testid="git-push" disabled={blocked || noRemote || status.ahead === 0} onClick={() => void push()} className={PAGE_BUTTON}>
              {busy === "push" ? <Spinner className="size-3.5" aria-hidden /> : <ArrowUp aria-hidden className="size-3.5" />}
              {t("git.push")}
              {status.ahead > 0 && <span className="tabular-nums text-primary">{status.ahead}</span>}
            </Button>
          </Explained>
        )}
      </div>
    </TooltipProvider>
  );
}
