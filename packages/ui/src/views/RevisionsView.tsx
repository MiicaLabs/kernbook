import { ChevronRight, Columns2, History, Pencil, RotateCcw, Rows2, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { PAGE_BUTTON, PageHeader } from "../components/RuntimeRow";
import { DiffView, type DiffMode } from "../components/revisions/DiffView";
import { RevisionBadges } from "../components/revisions/RevisionBadges";
import { RevisionPicker } from "../components/revisions/RevisionPicker";
import { useRevisions } from "../components/revisions/use-revisions";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import { diffLines, diffStats } from "../lib/diff";
import { defaultBase, matchesSearch, revisionLabel } from "../lib/revisions";
import { cn } from "../lib/utils";
import type { GitPullStrategy, Revision } from "../ports";
import { Badge } from "../primitives/badge";
import { Button } from "../primitives/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../primitives/collapsible";
import { Input } from "../primitives/input";
import { ScrollArea } from "../primitives/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "../primitives/toggle-group";
import { GitView } from "./GitView";

const basename = (path: string) => path.split("/").filter(Boolean).pop() ?? path;

/** Fetches the text of the revisions the page shows, once each. */
function useRevisionText(path: string | null, ids: (number | undefined)[], version: number) {
  const transport = useTransport();
  const cache = useRef(new Map<string, string>());
  const [texts, setTexts] = useState<Record<number, string>>({});
  const [failed, setFailed] = useState(false);
  const wanted = ids.filter((id): id is number => id !== undefined);
  const key = wanted.join(",");
  useEffect(() => {
    if (!path) return;
    let live = true;
    setFailed(false);
    void Promise.all(
      wanted.map(async (id) => {
        const cached = cache.current.get(`${path}:${id}`);
        if (cached !== undefined) return [id, cached] as const;
        const { content } = await transport.getRevision(path, id);
        cache.current.set(`${path}:${id}`, content);
        return [id, content] as const;
      }),
    ).then(
      (pairs) => live && setTexts(Object.fromEntries(pairs)),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
    // `key` stands for the list of ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transport, path, key, version]);
  return { texts, failed };
}

function RevisionItem({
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
  const date = new Date(revision.createdAt * 1000).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <li>
      <button
        type="button"
        data-testid={`revision-item-${revision.id}`}
        aria-current={selected}
        onClick={onSelect}
        className={cn(
          "flex w-full flex-col gap-1 rounded-[10px] px-3 py-2 text-left transition-colors hover:bg-surface-hover",
          selected && "bg-surface-card shadow-[inset_0_0_0_1px_var(--divider)]",
        )}
      >
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-on-surface">{revisionLabel(revision, t)}</span>
          {head && (
            <Badge variant="secondary" className="h-auto px-1.5 py-0 text-[11px] font-normal">
              {t("revisions.current")}
            </Badge>
          )}
        </span>
        <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-on-surface-muted">
          {date}
          <RevisionBadges revision={revision} />
        </span>
      </button>
    </li>
  );
}

/** The name of a revision, and a way to change it. */
function RevisionTitle({ revision, path, onRenamed }: { revision: Revision; path: string; onRenamed: () => void }) {
  const { t } = useI18n();
  const transport = useTransport();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const label = revisionLabel(revision, t);
  if (!editing) {
    return (
      <div className="flex min-w-0 items-center gap-1.5">
        <h2 data-testid="revision-title" className="min-w-0 truncate text-[16px] font-semibold text-on-surface">
          {label}
        </h2>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={t("revisions.rename")}
          data-testid="revision-rename"
          className="text-on-surface-muted hover:text-primary"
          onClick={() => {
            setDraft(revision.title ?? "");
            setEditing(true);
          }}
        >
          <Pencil aria-hidden />
        </Button>
      </div>
    );
  }
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        transport.renameRevision(path, revision.id, draft).then(
          () => {
            setEditing(false);
            onRenamed();
          },
          (err) => toast.error(String(err)),
        );
      }}
    >
      <Input
        autoFocus
        data-testid="revision-rename-input"
        aria-label={t("revisions.rename")}
        placeholder={t("revisions.namePlaceholder")}
        value={draft}
        maxLength={120}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
        className="h-8 w-64 text-[13px]"
      />
      <Button type="submit" size="sm" className="h-8 rounded-full text-[12px]">
        {t("revisions.saveName")}
      </Button>
    </form>
  );
}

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
  onBranchSwitched,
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
  onBranchSwitched: () => void;
}) {
  const { t } = useI18n();
  const revisions = useRevisions(notebookPath, version);
  const [selectedId, setSelectedId] = useState<number | null>(initialRevisionId ?? null);
  const [baseId, setBaseId] = useState<number | null>(null);
  const [mode, setMode] = useState<DiffMode>("split");
  const [query, setQuery] = useState("");
  const [gitOpen, setGitOpen] = useState(false);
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
    <div data-testid="revisions-view" className="mx-auto flex max-w-[1200px] flex-col gap-6 pb-8">
      <PageHeader
        icon={History}
        title={t("revisions.title")}
        subtitle={notebookPath ? basename(notebookPath) : t("revisions.noNotebook")}
      />

      <Collapsible open={gitOpen} onOpenChange={setGitOpen}>
        <CollapsibleTrigger
          data-testid="revisions-git-toggle"
          render={<Button variant="outline" size="sm" className={PAGE_BUTTON} />}
        >
          <ChevronRight aria-hidden className={cn("size-3.5 transition-transform", gitOpen && "rotate-90")} />
          {t("revisions.gitSync")}
        </CollapsibleTrigger>
        <CollapsibleContent className="pt-4">
          <GitView embedded strategy={strategy} unsaved={unsaved} onChanged={onGitChanged} onBranchSwitched={onBranchSwitched} />
        </CollapsibleContent>
      </Collapsible>

      {!notebookPath || revisions.length === 0 ? (
        <p data-testid="revisions-empty" className="rounded-card border border-divider bg-surface-card px-4 py-6 text-[13px] text-on-surface-muted">
          {notebookPath ? t("revisions.empty") : t("revisions.noNotebook")}
        </p>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <section aria-label={t("revisions.list")} className="flex flex-col gap-3">
            <div className="relative">
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-on-surface-muted" />
              <Input
                data-testid="revision-search"
                aria-label={t("revisions.search")}
                placeholder={t("revisions.search")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-8 bg-surface-inset pl-8 text-[13px]"
              />
            </div>
            <ScrollArea className="max-h-[60vh]">
              <ol data-testid="revision-list" className="flex flex-col gap-0.5 pr-2">
                {visible.map((r) => (
                  <RevisionItem
                    key={r.id}
                    revision={r}
                    head={r.id === head?.id}
                    selected={r.id === selected?.id}
                    onSelect={() => {
                      setSelectedId(r.id);
                      setBaseId(null);
                    }}
                  />
                ))}
                {visible.length === 0 && <li className="px-3 py-2 text-[13px] text-on-surface-muted">{t("revisions.noMatch")}</li>}
              </ol>
            </ScrollArea>
          </section>

          {selected && notebookPath && (
            <section aria-label={t("revisions.compare")} className="flex min-w-0 flex-col gap-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <RevisionTitle key={selected.id} revision={selected} path={notebookPath} onRenamed={onRenamed} />
                  <span className="flex flex-wrap items-center gap-1.5 text-[12px] text-on-surface-variant">
                    <RevisionBadges revision={selected} />
                    {stats && (
                      <span data-testid="revision-stats" className="font-mono">
                        <span className="text-emerald">+{stats.added}</span> <span className="text-on-error-container">−{stats.removed}</span>
                      </span>
                    )}
                  </span>
                </div>
                <Button
                  size="sm"
                  disabled={busy || identicalToFile}
                  data-testid="revision-use"
                  title={identicalToFile ? t("revisions.alreadyCurrent") : undefined}
                  onClick={() => (unsaved ? setConfirming(true) : void restore())}
                  className="h-8 gap-1.5 rounded-full px-3.5 text-[12px]"
                >
                  <RotateCcw className="size-3.5" aria-hidden />
                  {t("revisions.use")}
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[12px] text-on-surface-variant">
                  {t("revisions.comparedWith")}
                  {revisions.length > 1 ? (
                    <RevisionPicker
                      revisions={revisions}
                      selected={base}
                      exclude={selected.id}
                      emptyLabel={t("revisions.nothing")}
                      onSelect={setBaseId}
                    />
                  ) : (
                    <span>{t("revisions.nothing")}</span>
                  )}
                </div>
                <ToggleGroup
                  aria-label={t("revisions.layout")}
                  value={[mode]}
                  onValueChange={([next]) => (next === "split" || next === "unified") && setMode(next)}
                >
                  <ToggleGroupItem value="split" size="sm" variant="outline" data-testid="diff-mode-split" aria-label={t("revisions.sideBySide")} className="gap-1.5 px-2.5 text-[12px]">
                    <Columns2 aria-hidden className="size-3.5" />
                    {t("revisions.sideBySide")}
                  </ToggleGroupItem>
                  <ToggleGroupItem value="unified" size="sm" variant="outline" data-testid="diff-mode-unified" aria-label={t("revisions.unified")} className="gap-1.5 px-2.5 text-[12px]">
                    <Rows2 aria-hidden className="size-3.5" />
                    {t("revisions.unified")}
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>

              {failed ? (
                <p className="text-[13px] text-on-error-container">{t("revisions.loadFailed")}</p>
              ) : ready ? (
                <DiffView key={`${base?.id ?? "none"}-${selected.id}`} oldText={oldText ?? ""} newText={newText} mode={mode} />
              ) : (
                <p className="text-[13px] text-on-surface-muted">{t("revisions.loading")}</p>
              )}
            </section>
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
