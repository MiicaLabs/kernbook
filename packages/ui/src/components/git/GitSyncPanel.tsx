import { AlertTriangle, ArrowDown, ArrowUp, GitBranch } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import type { GitPullStrategy, GitRepoStatus, GitSyncErrorKind, GitSyncResult, KernbookTransport } from "../../ports";
import { Badge } from "../../primitives/badge";
import { Button } from "../../primitives/button";
import { Input } from "../../primitives/input";
import { DeviceFlowPanel } from "./DeviceFlowPanel";
import { useGitStatus } from "./use-git-status";

type FileState = "staged" | "modified" | "untracked";

const filesOf = (status: GitRepoStatus): { path: string; state: FileState }[] => [
  ...status.staged.map((path) => ({ path, state: "staged" as const })),
  ...status.modified.map((path) => ({ path, state: "modified" as const })),
  ...status.untracked.map((path) => ({ path, state: "untracked" as const })),
];

/**
 * The Git sync popover: repository state, changed files, commit, pull and push, the conflict notice and the
 * GitHub sign-in. Pull follows `strategy`, the default of the preferences.
 */
export function GitSyncPanel({
  transport: given,
  strategy,
  onChanged,
}: {
  transport?: KernbookTransport;
  strategy: GitPullStrategy;
  /** Called after anything that changes the repository, so a trigger outside can refresh its summary. */
  onChanged?: () => void;
}) {
  const fromContext = useTransport();
  const transport = given ?? fromContext;
  const { t } = useI18n();
  const { status, auth, error, refresh } = useGitStatus(transport);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<"init" | "commit" | "pull" | "push" | "abort" | null>(null);
  const [failure, setFailure] = useState<{ kind: GitSyncErrorKind; message: string } | null>(null);

  const changed = () => {
    onChanged?.();
    return refresh();
  };

  const run = async (kind: NonNullable<typeof busy>, action: () => Promise<void>) => {
    setBusy(kind);
    setFailure(null);
    try {
      await action();
    } catch (err) {
      toast.error(String(err));
    } finally {
      setBusy(null);
      await changed();
    }
  };

  const sync = (kind: "pull" | "push" | "abort", okKey: "git.pulled" | "git.pushed" | "git.aborted") =>
    run(kind, async () => {
      const result: GitSyncResult = await (kind === "pull"
        ? transport.gitPull(strategy)
        : kind === "push"
          ? transport.gitPush()
          : transport.gitAbortSync());
      if (result.ok) toast.success(t(okKey));
      else if (result.error) setFailure({ kind: result.error.kind, message: result.error.message });
    });

  if (error && !status) {
    return <p role="alert" data-testid="git-sync-panel" className="text-[12px] text-on-error-container">{t("git.statusError", { error })}</p>;
  }
  if (!status) return <p data-testid="git-sync-panel" className="text-[12px] text-on-surface-muted">{t("git.loading")}</p>;

  if (!status.is_repo) {
    return (
      <div data-testid="git-sync-panel" className="flex flex-col gap-3">
        <p className="text-[13px] text-on-surface-variant">{t("git.notRepo")}</p>
        <Button
          size="sm"
          data-testid="git-init"
          disabled={busy === "init"}
          onClick={() =>
            void run("init", async () => {
              await transport.gitInit();
            })
          }
          className="h-8 w-fit rounded-full bg-primary px-4 text-xs text-on-primary hover:opacity-90"
        >
          {t("git.init")}
        </Button>
      </div>
    );
  }

  const files = filesOf(status);
  const authName =
    status.active_auth_source === "github_oauth"
      ? auth?.username
        ? t("git.auth.github_oauth", { user: auth.username })
        : t("git.auth.github_oauth_anon")
      : t(`git.auth.${status.active_auth_source}`);

  return (
    <div data-testid="git-sync-panel" className="flex flex-col gap-3 text-[13px] text-on-surface">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1 font-medium" data-testid="git-branch">
          <GitBranch aria-hidden className="size-3.5" />
          {status.branch ?? t("git.detached")}
        </span>
        <Badge variant="outline" data-testid="git-remote" className="h-auto border-divider bg-surface-inset px-2 py-0.5 text-[11px] font-normal text-on-surface-variant">
          {status.github_repo ?? (status.remote_url ? t("git.remoteOther", { url: status.remote_url }) : t("git.noRemote"))}
        </Badge>
      </div>
      <p className="text-[12px] text-on-surface-variant" data-testid="git-auth">
        {t("git.authLabel")} <span className="font-medium text-on-surface">{authName}</span>
      </p>

      {status.has_conflicts && (
        <div role="alert" data-testid="git-conflict" className="flex flex-col gap-2 rounded-lg border border-divider bg-amber-container p-3 text-on-amber-container">
          <p className="flex items-center gap-1.5 font-medium">
            <AlertTriangle aria-hidden className="size-4" />
            {t("git.conflictTitle")}
          </p>
          <p className="text-[12px]">{t("git.conflictBody", { count: status.conflicted_files.length })}</p>
          <ul className="font-mono text-[11px]">
            {status.conflicted_files.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
          <Button
            variant="outline"
            size="sm"
            data-testid="git-abort"
            disabled={busy !== null}
            onClick={() => void sync("abort", "git.aborted")}
            className="h-7 w-fit rounded-full border-divider bg-surface-panel text-xs text-on-surface"
          >
            {t("git.abort")}
          </Button>
        </div>
      )}

      <section aria-label={t("git.changes")} className="flex flex-col gap-1">
        <h3 className="text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">{t("git.changes")}</h3>
        {files.length === 0 ? (
          <p className="text-[12px] text-on-surface-muted" data-testid="git-clean">{t("git.clean")}</p>
        ) : (
          <ul data-testid="git-files" className="max-h-36 overflow-y-auto rounded-lg border border-divider bg-surface-inset">
            {files.map((f) => (
              <li key={`${f.state}:${f.path}`} className="flex items-center justify-between gap-2 px-2 py-1">
                <span className="truncate font-mono text-[12px]" title={f.path}>{f.path}</span>
                <span className="shrink-0 text-[11px] text-on-surface-muted">{t(`git.file.${f.state}`)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const text = message.trim();
          if (!text) return;
          void run("commit", async () => {
            try {
              const result = await transport.gitCommit(text);
              setMessage("");
              toast.success(t("git.committed", { sha: result.sha.slice(0, 7), summary: result.summary }));
            } catch (err) {
              toast.error(t("git.commitFailed", { error: String(err) }));
            }
          });
        }}
      >
        <Input
          data-testid="git-commit-message"
          aria-label={t("git.commitMessage")}
          placeholder={t("git.commitPlaceholder")}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="h-8 bg-surface-inset text-[13px] placeholder:text-on-surface-muted"
        />
        <Button
          type="submit"
          size="sm"
          data-testid="git-commit"
          disabled={busy !== null || message.trim() === "" || files.length === 0}
          className="h-8 shrink-0 rounded-full bg-primary px-3 text-xs text-on-primary hover:opacity-90"
        >
          {t("git.commit")}
        </Button>
      </form>

      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" data-testid="git-pull" disabled={busy !== null || status.has_conflicts} onClick={() => void sync("pull", "git.pulled")} className="h-8 gap-1 rounded-full border-divider text-xs">
          <ArrowDown aria-hidden className="size-3.5" />
          {t("git.pull")}
          {status.behind > 0 && <span className="tabular-nums">{status.behind}</span>}
        </Button>
        <Button variant="outline" size="sm" data-testid="git-push" disabled={busy !== null || status.has_conflicts} onClick={() => void sync("push", "git.pushed")} className="h-8 gap-1 rounded-full border-divider text-xs">
          <ArrowUp aria-hidden className="size-3.5" />
          {t("git.push")}
          {status.ahead > 0 && <span className="tabular-nums">{status.ahead}</span>}
        </Button>
        {busy && <span role="status" className="text-[12px] text-on-surface-muted">{t("git.working")}</span>}
      </div>

      {failure && (
        <p role="alert" data-testid="git-error" data-kind={failure.kind} className="text-[12px] text-on-error-container">
          {failure.kind === "other" ? t("git.error.other", { message: failure.message }) : t(`git.error.${failure.kind}`)}
        </p>
      )}

      <DeviceFlowPanel auth={auth} remoteOnGithub={status.github_repo !== null || status.remote_url === null} transport={transport} onAuthChange={() => void changed()} />
    </div>
  );
}
