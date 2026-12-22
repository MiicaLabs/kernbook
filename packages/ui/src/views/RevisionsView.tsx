import { Columns2, History, Pencil, RotateCcw, Rows2, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { GitActions } from "../components/git/GitActions";
import { PageHeader } from "../components/RuntimeRow";
import { DiffView, type DiffMode } from "../components/revisions/DiffView";
import { RevisionBadges } from "../components/revisions/RevisionBadges";
import { RevisionPicker } from "../components/revisions/RevisionPicker";
import { useRevisions } from "../components/revisions/use-revisions";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import { diffLines, diffStats } from "../lib/diff";
import { defaultBase, fullDate, matchesSearch, relativeTime, revisionLabel } from "../lib/revisions";
import { cn } from "../lib/utils";
import type { GitPullStrategy, Revision } from "../ports";
import { Badge } from "../primitives/badge";
import { Button } from "../primitives/button";
import { Input } from "../primitives/input";
import { ScrollArea } from "../primitives/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "../primitives/toggle-group";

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
  return (
    <li>
      <button
        type="button"
        data-testid={`revision-item-${revision.id}`}
        aria-current={selected}
        onClick={onSelect}
        className={cn(
          "flex w-full flex-col gap-0.5 rounded-[10px] border border-transparent px-3 py-2 text-left transition-colors hover:bg-surface-hover",
          selected && "border-divider bg-surface-card hover:bg-surface-card",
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
          <time title={fullDate(revision.createdAt, locale)}>{relativeTime(revision.createdAt, locale)}</time>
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
          <p className="max-w-sm text-[13px] text-on-surface-muted">{notebookPath ? t("revisions.empty") : t("revisions.noNotebook")}</p>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] gap-6 lg:grid-cols-[16rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[18rem_minmax(0,1fr)]">
          <section aria-label={t("revisions.list")} className="flex min-h-0 flex-col gap-3">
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
            {/* Above the diff on a narrow window the list keeps a short cap (on the viewport: the root's height does not bound it); beside it, the list takes the column's height. */}
            <ScrollArea className="min-h-0 flex-1 max-lg:[&>[data-slot=scroll-area-viewport]]:max-h-48">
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
            <section aria-label={t("revisions.compare")} className="flex min-h-0 min-w-0 flex-col gap-4">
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
                <div className="flex min-w-0 items-center gap-2 text-[12px] text-on-surface-variant">
                  <span className="shrink-0">{t("revisions.comparedWith")}</span>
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
                <div data-testid="revision-diff-scroll" className="min-h-40 flex-1 overflow-y-auto overflow-x-hidden rounded-card">
                  <DiffView key={`${base?.id ?? "none"}-${selected.id}`} oldText={oldText ?? ""} newText={newText} mode={mode} />
                </div>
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
