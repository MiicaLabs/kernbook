import { Columns2, Rows2 } from "lucide-react";
import { useI18n } from "../../i18n";
import type { Revision } from "../../ports";
import { ToggleGroup, ToggleGroupItem } from "../../primitives/toggle-group";
import type { DiffMode } from "./DiffView";
import { RevisionPicker } from "./RevisionPicker";

/** What the selected revision is compared with, and the diff layout. */
export function CompareBar({
  revisions,
  base,
  selectedId,
  mode,
  onBaseChange,
  onModeChange,
}: {
  revisions: Revision[];
  base: Revision | undefined;
  selectedId: number;
  mode: DiffMode;
  onBaseChange: (id: number) => void;
  onModeChange: (mode: DiffMode) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2 type-label text-on-surface-variant">
        <span className="shrink-0">{t("revisions.comparedWith")}</span>
        {revisions.length > 1 ? (
          <RevisionPicker revisions={revisions} selected={base} exclude={selectedId} emptyLabel={t("revisions.nothing")} onSelect={onBaseChange} />
        ) : (
          <span>{t("revisions.nothing")}</span>
        )}
      </div>
      <ToggleGroup
        aria-label={t("revisions.layout")}
        value={[mode]}
        onValueChange={([next]) => (next === "split" || next === "unified") && onModeChange(next)}
      >
        <ToggleGroupItem value="split" size="sm" variant="outline" data-testid="diff-mode-split" aria-label={t("revisions.sideBySide")} className="gap-1.5 px-2.5 type-label">
          <Columns2 aria-hidden className="size-3.5" />
          {t("revisions.sideBySide")}
        </ToggleGroupItem>
        <ToggleGroupItem value="unified" size="sm" variant="outline" data-testid="diff-mode-unified" aria-label={t("revisions.unified")} className="gap-1.5 px-2.5 type-label">
          <Rows2 aria-hidden className="size-3.5" />
          {t("revisions.unified")}
        </ToggleGroupItem>
      </ToggleGroup>
    </div>
  );
}
