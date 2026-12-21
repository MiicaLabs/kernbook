import { FolderOpen } from "lucide-react";
import { useI18n } from "../i18n";
import { Button } from "../kit";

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
        <p className="type-body text-on-amber-container truncate">
          {t("draft.body", { folder: folder || t("draft.defaultFolder") })}
        </p>
      </div>
      <Button
        variant="surface"
        size="pill-sm"
        onClick={onChooseFolder}
        className="shrink-0"
      >
        {t("draft.changeFolder")}
      </Button>
    </div>
  );
}
