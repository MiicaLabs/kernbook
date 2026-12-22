import { useI18n } from "../../i18n";
import type { Revision } from "../../ports";
import { CompareBar } from "./CompareBar";
import { DiffView, type DiffMode } from "./DiffView";
import { RevisionDetailHeader } from "./RevisionDetailHeader";

/** The right column: the selected revision, what it is compared with, and the diff. */
export function RevisionDetail({
  revisions,
  selected,
  base,
  path,
  mode,
  failed,
  ready,
  oldText,
  newText,
  stats,
  busy,
  identicalToFile,
  onRenamed,
  onUse,
  onBaseChange,
  onModeChange,
}: {
  revisions: Revision[];
  selected: Revision;
  base: Revision | undefined;
  path: string;
  mode: DiffMode;
  failed: boolean;
  ready: boolean;
  oldText: string | undefined;
  newText: string | undefined;
  stats: { added: number; removed: number } | null;
  busy: boolean;
  identicalToFile: boolean;
  onRenamed: () => void;
  onUse: () => void;
  onBaseChange: (id: number) => void;
  onModeChange: (mode: DiffMode) => void;
}) {
  const { t } = useI18n();
  return (
    <section aria-label={t("revisions.compare")} className="flex min-h-0 min-w-0 flex-col gap-4">
      <RevisionDetailHeader
        selected={selected}
        path={path}
        stats={stats}
        busy={busy}
        identicalToFile={identicalToFile}
        onRenamed={onRenamed}
        onUse={onUse}
      />

      <CompareBar
        revisions={revisions}
        base={base}
        selectedId={selected.id}
        mode={mode}
        onBaseChange={onBaseChange}
        onModeChange={onModeChange}
      />

      {failed ? (
        <p className="type-body text-on-error-container">{t("revisions.loadFailed")}</p>
      ) : ready && newText !== undefined ? (
        <div data-testid="revision-diff-scroll" className="min-h-40 flex-1 overflow-y-auto overflow-x-hidden rounded-card">
          <DiffView key={`${base?.id ?? "none"}-${selected.id}`} oldText={oldText ?? ""} newText={newText} mode={mode} />
        </div>
      ) : (
        <p className="type-body text-on-surface-muted">{t("revisions.loading")}</p>
      )}
    </section>
  );
}
