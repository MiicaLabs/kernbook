import { FileX, LogOut, ShieldAlert } from "lucide-react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useI18n } from "../i18n";
import { Button } from "../kit";

/** The shell's confirmations: discarding unsaved edits, trusting a broad folder, and quitting. */
export function ShellDialogs({
  notebookName,
  dirty,
  discardOpen,
  onCancelDiscard,
  onConfirmDiscard,
  broadTrustOpen,
  workspaceDir,
  onCancelBroadTrust,
  onConfirmBroadTrust,
  quitOpen,
  onCancelQuit,
  onQuit,
  onSaveAndQuit,
}: {
  /** The open notebook's file name, empty for a draft or none. */
  notebookName: string;
  dirty: boolean;
  discardOpen: boolean;
  onCancelDiscard: () => void;
  onConfirmDiscard: () => void;
  broadTrustOpen: boolean;
  workspaceDir: string | undefined;
  onCancelBroadTrust: () => void;
  onConfirmBroadTrust: () => void;
  quitOpen: boolean;
  onCancelQuit: () => void;
  onQuit: () => void;
  onSaveAndQuit: () => void;
}) {
  const { t } = useI18n();
  const name = notebookName || t("app.untitled");
  return (
    <>
      <ConfirmDialog
        open={discardOpen}
        title={t("app.discardTitle")}
        icon={<FileX />}
        description={t("app.discardBody", { name })}
        cancelLabel={t("app.keepEditing")}
        confirmLabel={t("app.discard")}
        onCancel={onCancelDiscard}
        onConfirm={onConfirmDiscard}
      />

      <ConfirmDialog
        open={broadTrustOpen}
        title={t("app.broadTitle")}
        icon={<ShieldAlert />}
        description={
          <>
            <code className="rounded bg-surface-inset px-1.5 py-0.5 font-mono type-label text-on-surface">
              {workspaceDir ?? t("app.thisFolder")}
            </code>{" "}
            {t("app.broadBody")}
          </>
        }
        confirmLabel={t("app.trustAnyway")}
        onCancel={onCancelBroadTrust}
        onConfirm={onConfirmBroadTrust}
      />

      <ConfirmDialog
        open={quitOpen}
        title={dirty ? t("app.quitDirtyTitle") : t("app.quitTitle")}
        icon={<LogOut />}
        description={dirty ? t("app.quitDirtyBody", { name }) : t("app.quitBody")}
        confirmLabel={dirty ? t("app.quitWithoutSaving") : t("app.quit")}
        destructive={dirty}
        onCancel={onCancelQuit}
        onConfirm={onQuit}
        extra={
          dirty && (
            <Button className="h-9 rounded-full px-4 type-body font-medium" onClick={onSaveAndQuit}>
              {t("app.saveAndQuit")}
            </Button>
          )
        }
      />
    </>
  );
}
