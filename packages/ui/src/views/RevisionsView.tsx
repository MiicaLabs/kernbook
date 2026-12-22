import { History } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { GitActions } from "../components/git/GitActions";
import { PageHeader } from "../kit";
import type { DiffMode } from "../components/revisions/DiffView";
import { RevisionDetail } from "../components/revisions/RevisionDetail";
import { RevisionList } from "../components/revisions/RevisionList";
import { useRevisions } from "../components/revisions/use-revisions";
import { useRevisionText } from "../components/revisions/use-revision-text";
import { useI18n } from "../i18n";
import { diffLines, diffStats } from "../lib/diff";
import { defaultBase, matchesSearch, revisionLabel } from "../lib/revisions";
import type { GitPullStrategy } from "../ports";

const basename = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

/**
 * The history of the open notebook: every save in a searchable list on the left, and on the right what it
 * changed compared with another revision. Git sync and branches sit one fold below, for when they are needed.
 */
export function RevisionsView({
  notebookPath,
  unsaved,
  version,
  initialRevisionId,
  strategy,
  onRestore,
  onRenamed,
  onGitChanged,
}: {
  notebookPath: string | null;
  /** The open notebook has edits not yet written to disk. */
  unsaved: boolean;
  /** Moves on when something recorded a revision, so the list is read again. */
  version: number;
  /** The revision to show first, when the Inspector sent the user here. */
  initialRevisionId?: number | null;
  strategy: GitPullStrategy;
  /** Makes the file hold the revision; rejects when it cannot. */
  onRestore: (revisionId: number) => Promise<void>;
  onRenamed: () => void;
  onGitChanged: () => void;
}) {
  const { t } = useI18n();
  const revisions = useRevisions(notebookPath, version);
  const [selectedId, setSelectedId] = useState<number | null>(initialRevisionId ?? null);
  const [baseId, setBaseId] = useState<number | null>(null);
  // Side by side needs room; a narrow window starts on the single column.
  const [mode, setMode] = useState<DiffMode>(() => (typeof window !== "undefined" && window.innerWidth < 1280 ? "unified" : "split"));
  const [query, setQuery] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const head = revisions[0];
  const selected = revisions.find((r) => r.id === selectedId) ?? head;
  const base =
    (baseId !== null ? revisions.find((r) => r.id === baseId) : undefined) ?? (selected ? defaultBase(revisions, selected) : undefined);
  const { texts, failed } = useRevisionText(notebookPath, [selected?.id, base?.id], version);

  const visible = useMemo(() => revisions.filter((r) => matchesSearch(r, revisionLabel(r, t), query)), [revisions, query, t]);
  const newText = selected ? texts[selected.id] : undefined;
  const oldText = base ? texts[base.id] : "";
  const ready = selected !== undefined && newText !== undefined && (base === undefined || oldText !== undefined);
  const stats = ready ? diffStats(diffLines(oldText ?? "", newText)) : null;
  const identicalToFile = selected !== undefined && head !== undefined && selected.sha === head.sha && !unsaved;

  const restore = async () => {
    if (!selected) return;
    setConfirming(false);
    setBusy(true);
    try {
      await onRestore(selected.id);
    } catch (err) {
      toast.error(t("revisions.restoreFailed", { error: String(err) }));
    } finally {
      setBusy(false);
    }
  };

  return (
    // The page fills the pane: the header and toolbars stay put, only the revision list and the diff scroll.
    <div data-testid="revisions-view" className="mx-auto flex h-full min-h-0 w-full max-w-[1200px] min-w-0 flex-col gap-6">
      <PageHeader
        icon={History}
        title={t("revisions.title")}
        subtitle={notebookPath ? basename(notebookPath) : undefined}
        actions={
          <GitActions
            strategy={strategy}
            defaultMessage={t("git.defaultMessage", { name: notebookPath ? basename(notebookPath) : "" })}
            onChanged={onGitChanged}
          />
        }
      />

      {!notebookPath || revisions.length === 0 ? (
        <div data-testid="revisions-empty" className="flex flex-col items-center gap-2 rounded-card border border-dashed border-divider px-6 py-12 text-center">
          <History aria-hidden className="size-6 text-on-surface-muted" />
          <p className="max-w-sm type-body text-on-surface-muted">{notebookPath ? t("revisions.empty") : t("revisions.noNotebook")}</p>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)]">
          <RevisionList
            visible={visible}
            headId={head?.id}
            selectedId={selected?.id}
            query={query}
            onQueryChange={setQuery}
            onSelect={(id) => {
              setSelectedId(id);
              setBaseId(null);
            }}
          />

          {selected && notebookPath && (
            <RevisionDetail
              revisions={revisions}
              selected={selected}
              base={base}
              path={notebookPath}
              mode={mode}
              failed={failed}
              ready={ready}
              oldText={oldText}
              newText={newText}
              stats={stats}
              busy={busy}
              identicalToFile={identicalToFile}
              onRenamed={onRenamed}
              onUse={() => (unsaved ? setConfirming(true) : void restore())}
              onBaseChange={setBaseId}
              onModeChange={setMode}
            />
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        title={t("revisions.confirmTitle")}
        description={t("revisions.confirmBody")}
        confirmLabel={t("revisions.confirmUse")}
        confirmTestId="revision-confirm-use"
        onConfirm={() => void restore()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
