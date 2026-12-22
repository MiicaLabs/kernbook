import { useEffect } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import type { WorkspaceFile } from "../ports";
import type { NotebookState } from "./use-notebook-state";

/** How long the notebook must sit unchanged before auto-save writes it. */
export const AUTOSAVE_DELAY_MS = 1500;

/**
 * In a trusted workspace an edited notebook that has its file is written once the edits pause. A file removed
 * from disk is left alone, since the warning asks the user to save it back on purpose.
 */
export function useAutoSave({
  enabled,
  trusted,
  files,
  notebook,
  bumpRevisions,
}: {
  enabled: boolean;
  trusted: boolean;
  files: WorkspaceFile[];
  notebook: NotebookState;
  bumpRevisions: () => void;
}) {
  const transport = useTransport();
  const { t } = useI18n();
  const { doc, docRef, dirty, setDirty } = notebook;
  useEffect(() => {
    if (!enabled || !trusted || !dirty || !doc?.path || !files.some((f) => f.path === doc.path)) return;
    const timer = window.setTimeout(() => {
      transport.saveNotebook(doc).then(
        // An edit made while writing leaves the notebook dirty, and the next pause saves it.
        () => {
          if (docRef.current === doc) setDirty(false);
          bumpRevisions();
        },
        (err) => toast.error(t("app.saveFailed", { error: String(err) })),
      );
    }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unchanged from the shell
  }, [enabled, trusted, dirty, doc, files, transport, t]);
}
