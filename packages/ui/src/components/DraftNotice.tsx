import { FolderOpen } from "lucide-react";
import { useI18n } from "../i18n";
import { Button } from "../primitives/button";

/** Tells a notebook that has no file yet where Save will put it, before the user finds out at the save dialog. */
export function DraftNotice({ folder, onChooseFolder }: { folder: string; onChooseFolder: () => void }) {
  const { t } = useI18n();
  return (
    <div
      role="region"
      aria-label={t("draft.ariaLabel")}
      className="shrink-0 bg-amber-container border-b border-divider px-4 py-2 flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <FolderOpen className="w-4 h-4 text-on-amber-container shrink-0" />
        <p className="text-[13px] text-on-amber-container truncate">
          {t("draft.body", { folder: folder || t("draft.defaultFolder") })}
        </p>
      </div>
      <Button
        variant="outline"
        size="sm"
        onClick={onChooseFolder}
        className="h-7 shrink-0 rounded-full bg-surface-panel border-divider text-on-surface hover:bg-surface-hover text-[11px]"
      >
        {t("draft.changeFolder")}
      </Button>
    </div>
  );
}
