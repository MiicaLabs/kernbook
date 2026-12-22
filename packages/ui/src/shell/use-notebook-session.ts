import { useCallback, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import { notebookDependencies } from "../lib/dependencies";
import type { Dependency, OpenedNotebook } from "../ports";
import { basename, guard, newCell, type ActiveRoute } from "./notebook-helpers";
import type { NotebookState } from "./use-notebook-state";

/**
 * Opening, creating, closing and saving the notebook held in memory. Only one notebook lives in memory, so replacing
 * it asks first when it has unsaved edits.
 */
export function useNotebookSession({
  notebook,
  refreshFiles,
  refreshStatus,
  refreshVariables,
  clearVariables,
  syncPackages,
  setRoute,
  bumpRevisions,
}: {
  notebook: NotebookState;
  refreshFiles: () => Promise<unknown>;
  refreshStatus: () => Promise<unknown>;
  refreshVariables: () => Promise<unknown>;
  clearVariables: () => void;
  syncPackages: (path: string | null, dependencies: Dependency[], report?: boolean) => void;
  setRoute: (route: ActiveRoute) => void;
  bumpRevisions: () => void;
}) {
  const { t } = useI18n();
  const transport = useTransport();
  const { doc, setDoc, setCachedOutputs, dirty, setDirty } = notebook;
  // Action waiting for the user to confirm discarding unsaved edits.
  const [pendingDiscard, setPendingDiscard] = useState<(() => void) | null>(null);

  const showOpened = ({ cached_outputs, ...opened }: OpenedNotebook, navigate = true) => {
    clearVariables();
    syncPackages(opened.path, notebookDependencies(opened), true);
    setDoc(opened);
    setCachedOutputs(Object.fromEntries(cached_outputs.map((c) => [c.cell_id, c])));
    setDirty(false);
    // Opening a notebook may have recorded a revision of what changed outside the app.
    bumpRevisions();
    if (navigate) setRoute("notebook");
    void refreshFiles();
    void refreshStatus();
    void refreshVariables();
  };

  const discardable = (action: () => void) => (dirty ? setPendingDiscard(() => action) : action());

  const openDialog = () =>
    discardable(() =>
      void guard(transport.openNotebookDialog().then((opened) => opened && showOpened(opened))),
    );
  const openFile = (path: string) =>
    path === doc?.path
      ? setRoute("notebook")
      : discardable(() => void guard(transport.loadNotebook(path).then(showOpened)));
  // Makes the notebook file hold a revision, then shows the notebook as it now is.
  const restoreRevision = async (revisionId: number) => {
    if (!doc?.path) return;
    const opened = await transport.restoreRevision(doc.path, revisionId);
    showOpened(opened, false);
    bumpRevisions();
    toast.success(t("revisions.restored", { name: basename(doc.path) }));
  };

  const newNotebook = () =>
    discardable(() => {
      clearVariables();
      void transport.stopKernel().catch(() => {});
      syncPackages("", []);
      setDoc({
        path: "",
        default_kernel: "rust",
        crates: [],
        dependencies: [],
        cells: [newCell("rust")],
      });
      setCachedOutputs({});
      setDirty(false);
      setRoute("notebook");
    });

  const closeNotebook = () =>
    discardable(() => {
      clearVariables();
      void transport.stopKernel().catch(() => {});
      void transport.closeNotebook().catch(() => {});
      syncPackages(null, []);
      setDoc(null);
      setCachedOutputs({});
      setDirty(false);
      setRoute("welcome");
    });

  // Saves to the notebook's file, or asks for a destination first (Save As, or no file yet).
  // Resolves to whether the notebook was written.
  const save = useCallback(
    async (saveAs = false): Promise<boolean> => {
      if (!doc) return false;
      try {
        let path: string | null = doc.path;
        if (saveAs || !path) path = await transport.saveNotebookAs(doc);
        else await transport.saveNotebook(doc);
        if (!path) return false;
        setDoc((d) => d && { ...d, path });
        setDirty(false);
        bumpRevisions();
        toast.success(t("app.saved", { name: basename(path) }));
        // The backend moved the workspace to the file's folder; list it again.
        await Promise.all([refreshFiles(), refreshStatus()]);
        return true;
      } catch (err) {
        toast.error(t("app.saveFailed", { error: String(err) }));
        return false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unchanged from the shell
    [doc, transport, refreshFiles, refreshStatus],
  );

  // The open notebook follows its file when it is renamed or moved; its cells and unsaved edits are untouched.
  const followPath = (from: string, to: string) =>
    setDoc((d) =>
      d && (d.path === from || d.path.startsWith(`${from}/`)) ? { ...d, path: to + d.path.slice(from.length) } : d,
    );

  return {
    showOpened,
    followPath,
    discardable,
    pendingDiscard,
    setPendingDiscard,
    openDialog,
    openFile,
    restoreRevision,
    newNotebook,
    closeNotebook,
    save,
  };
}

export type NotebookSession = ReturnType<typeof useNotebookSession>;
