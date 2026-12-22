import { FileText, X } from "lucide-react";
import { useI18n } from "../i18n";
import { Button } from "../kit";

/** The sidebar row of the notebook held in memory. */
export function NotebookRow({
  name,
  active,
  open,
  unsaved,
  onOpen,
  onClose,
}: {
  name: string;
  active: boolean;
  /** The notebook held in memory: it shows the unsaved dot and the close button. */
  open: boolean;
  unsaved: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <div
      className={`group flex items-center rounded-full type-label font-medium transition-colors ${
        active
          ? "bg-primary-container text-on-primary-container"
          : "text-on-surface-variant hover:text-on-surface hover:bg-surface-hover"
      }`}
    >
      <Button
        variant="ghost"
        onClick={onOpen}
        className="h-auto min-w-0 flex-1 justify-start gap-2 rounded-full px-2.5 py-1.5 text-left type-label hover:bg-transparent"
      >
        <FileText className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate">{name}</span>
        {unsaved && (
          <span
            role="img"
            aria-label={t("app.unsavedChanges")}
            className="w-1.5 h-1.5 rounded-full bg-amber shrink-0"
          />
        )}
      </Button>
      {open && (
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onClose}
          aria-label={t("app.closeNotebook")}
          title={t("app.closeNotebook")}
          className="mr-1 size-5 rounded-full opacity-0 hover:bg-surface-hover group-hover:opacity-100 focus-visible:opacity-100"
        >
          <X className="w-3 h-3" />
        </Button>
      )}
    </div>
  );
}
