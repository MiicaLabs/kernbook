import { useCallback, useEffect, useState } from "react";
import { Check, GitBranch, GitCommitHorizontal, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { GitSyncPanel } from "../components/git/GitSyncPanel";
import { PAGE_BUTTON, PageHeader, RuntimeList } from "../components/RuntimeRow";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import type { GitBranchInfo, GitLogEntry, GitPullStrategy } from "../ports";
import { Button } from "../primitives/button";
import { Input } from "../primitives/input";

const HISTORY_LIMIT = 50;

/**
 * The Git page: changes, commit, pull and push on the left; local branches and the recent history on the right.
 * Switching branch is blocked while the open notebook has unsaved edits, so they never land on the wrong branch.
 */
export function GitView({ strategy, unsaved, onChanged, onBranchSwitched, embedded = false }: {
  strategy: GitPullStrategy;
  /** The open notebook has edits not yet written to disk. */
  unsaved: boolean;
  /** Called after anything that changes the repository, so the title bar pill can refresh. */
  onChanged: () => void;
  /** Called after a switch or a new branch, so the open notebook is read again from disk. */
  onBranchSwitched: () => void;
  /** Shown inside another page: no page title, only the branch and the Refresh button. */
  embedded?: boolean;
}) {
  const transport = useTransport();
  const { t, locale } = useI18n();
  const [branches, setBranches] = useState<GitBranchInfo[]>([]);
  const [history, setHistory] = useState<GitLogEntry[]>([]);
  const [newBranch, setNewBranch] = useState("");
  const [busy, setBusy] = useState(false);
  // Bumped after a branch switch so the sync panel reads the new branch's status.
  const [panelKey, setPanelKey] = useState(0);

  const load = useCallback(async () => {
    const [b, h] = await Promise.allSettled([transport.gitBranches(), transport.gitLog(HISTORY_LIMIT)]);
    if (b.status === "fulfilled") setBranches(b.value);
    if (h.status === "fulfilled") setHistory(h.value);
  }, [transport]);

  useEffect(() => {
    void load();
  }, [load]);

  const changed = () => {
    onChanged();
    void load();
  };
  // The sync panel keeps its own status, so Refresh remounts it to read the working tree again.
  const refresh = () => {
    setPanelKey((k) => k + 1);
    changed();
  };

  const switchTo = async (name: string, create: boolean) => {
    setBusy(true);
    try {
      await transport.gitSwitchBranch(name, create);
      toast.success(t(create ? "git.branchCreated" : "git.switched", { name }));
      if (create) setNewBranch("");
      setPanelKey((k) => k + 1);
      changed();
      onBranchSwitched();
    } catch (err) {
      toast.error(t("git.switchFailed", { error: String(err) }));
    } finally {
      setBusy(false);
    }
  };

  const current = branches.find((b) => b.current)?.name;
  const date = (ts: number) => new Date(ts * 1000).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

  return (
    <div data-testid="git-view" className={embedded ? "flex flex-col gap-6" : "mx-auto flex max-w-[1100px] flex-col gap-6 pb-8"}>
      {embedded ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] text-on-surface-variant">{current ? t("git.onBranch", { name: current }) : null}</p>
          <Button variant="outline" size="sm" onClick={refresh} className={PAGE_BUTTON}>
            <RefreshCw className="size-3.5" />
            {t("git.refresh")}
          </Button>
        </div>
      ) : (
        <PageHeader
          icon={GitBranch}
          title={t("git.title")}
          subtitle={current ? t("git.onBranch", { name: current }) : undefined}
          actions={
            <Button variant="outline" size="sm" onClick={refresh} className={PAGE_BUTTON}>
              <RefreshCw className="size-3.5" />
              {t("git.refresh")}
            </Button>
          }
        />
      )}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section aria-label={t("git.changes")} className="rounded-card border border-divider bg-surface-card p-4 cell-elevation">
          <GitSyncPanel key={panelKey} transport={transport} strategy={strategy} onChanged={changed} />
        </section>

        <div className="flex flex-col gap-6">
          <RuntimeList title={t("git.branches")}>
            {branches.map((b) => (
              <div key={b.name} className="flex items-center gap-3 px-4 py-2.5">
                <GitBranch aria-hidden className="size-4 shrink-0 text-on-surface-muted" />
                <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-on-surface">{b.name}</span>
                {b.current ? (
                  <span className="inline-flex items-center gap-1 text-[12px] text-primary">
                    <Check aria-hidden className="size-3.5" />
                    {t("git.currentBranch")}
                  </span>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    data-testid={`git-switch-${b.name}`}
                    disabled={busy || unsaved}
                    title={unsaved ? t("git.saveFirst") : undefined}
                    onClick={() => void switchTo(b.name, false)}
                    className={PAGE_BUTTON}
                  >
                    {t("git.switch")}
                  </Button>
                )}
              </div>
            ))}
            <form
              className="flex items-center gap-2 px-4 py-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                const name = newBranch.trim();
                if (name) void switchTo(name, true);
              }}
            >
              <Input
                data-testid="git-new-branch"
                aria-label={t("git.newBranch")}
                placeholder={t("git.newBranch")}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                value={newBranch}
                onChange={(e) => setNewBranch(e.target.value)}
                className="h-8 bg-surface-inset font-mono text-[13px] placeholder:font-sans placeholder:text-on-surface-muted"
              />
              <Button type="submit" variant="outline" size="sm" disabled={busy || !newBranch.trim()} className={PAGE_BUTTON}>
                <Plus className="size-3.5" />
                {t("git.createBranch")}
              </Button>
            </form>
          </RuntimeList>
          {unsaved && <p className="-mt-4 px-1 text-[12px] text-on-surface-muted">{t("git.saveFirst")}</p>}

          <RuntimeList title={t("git.history")}>
            {history.length === 0 ? (
              <p className="px-4 py-3 text-[13px] text-on-surface-muted">{t("git.noHistory")}</p>
            ) : (
              <ol data-testid="git-history" className="divide-y divide-divider">
                {history.map((c) => (
                  <li key={c.sha} className="flex items-start gap-3 px-4 py-2.5">
                    <GitCommitHorizontal aria-hidden className="mt-0.5 size-4 shrink-0 text-on-surface-muted" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] text-on-surface" title={c.summary}>{c.summary}</p>
                      <p className="text-[12px] text-on-surface-muted">
                        {c.author} · {date(c.timestamp)}
                      </p>
                    </div>
                    <code className="shrink-0 font-mono text-[12px] text-on-surface-variant select-text">{c.sha.slice(0, 7)}</code>
                  </li>
                ))}
              </ol>
            )}
          </RuntimeList>
        </div>
      </div>
    </div>
  );
}
