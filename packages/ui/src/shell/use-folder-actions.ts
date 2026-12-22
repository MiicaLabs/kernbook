import { useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import type { NotebookDocument } from "../ports";
import type { OnboardingFinish } from "../views/OnboardingView";
import { guard } from "./notebook-helpers";
import type { NotebookSession } from "./use-notebook-session";

/** Opening folders, creating the starter notebook and new notebooks inside the open folder. */
export function useFolderActions({
  doc,
  session,
  folderOpen,
  refreshFiles,
  refreshStatus,
  refreshWorkspaces,
  setLeftOpen,
}: {
  doc: NotebookDocument | null;
  session: NotebookSession;
  folderOpen: boolean;
  refreshFiles: () => Promise<unknown>;
  refreshStatus: () => Promise<unknown>;
  refreshWorkspaces: () => Promise<unknown>;
  setLeftOpen: (open: boolean) => void;
}) {
  const transport = useTransport();
  const { t, locale } = useI18n();
  const { discardable, showOpened, closeNotebook, newNotebook } = session;

  const openWorkspace = (path: string) =>
    guard(
      transport.openWorkspace(path).then(() => {
        if (doc && !doc.path) closeNotebook();
        return Promise.all([refreshFiles(), refreshStatus(), refreshWorkspaces()]);
      }),
    );
  // A failed write only offers the setup again at the next launch.
  const markOnboarded = () => void transport.setOnboardingCompleted().catch(() => {});
  const openStarter = () =>
    discardable(() => void guard(transport.createStarterWorkspace(false, undefined, undefined, locale).then(showOpened)));
  // The last onboarding step: creates the chosen notebook (never over an existing file) and opens it.
  const finishOnboarding = ({ template, inWorkspace, trust }: OnboardingFinish) =>
    discardable(
      () =>
        void guard(
          transport.createStarterWorkspace(trust && !inWorkspace, template, inWorkspace, locale).then(async (opened) => {
            markOnboarded();
            showOpened(opened);
            const after = await transport.getRuntimeStatus();
            if (trust && !inWorkspace && !after.trusted) toast.info(t("app.openedRestricted"));
          }),
        ),
    );
  const pickOnboardingFolder = () =>
    transport.openFolderDialog().then(async (dir) => {
      if (dir) await Promise.all([refreshFiles(), refreshStatus()]);
      return dir;
    });
  const openFolder = () =>
    guard(
      transport.openFolderDialog().then((dir) => {
        if (!dir) return;
        // An unsaved draft belongs to the folder it was made in; it would otherwise show as a phantom file here.
        if (doc && !doc.path) closeNotebook();
        return Promise.all([refreshFiles(), refreshStatus(), refreshWorkspaces()]);
      }),
    );

  // Restricted Mode runs nothing: the user can read the folder's files before trusting it.
  const inspectFiles = () => {
    setLeftOpen(true);
    void guard(transport.openWorkspaceInFinder());
  };

  // With a folder open a new notebook is a file of that folder, named in the tree; without one it is a draft.
  const [treeRequest, setTreeRequest] = useState<{ kind: "notebook" | "folder"; id: number } | null>(null);
  const askTree = (kind: "notebook" | "folder") => {
    setLeftOpen(true);
    setTreeRequest({ kind, id: Date.now() });
  };
  const newNotebookHere = () => (folderOpen ? askTree("notebook") : newNotebook());

  return {
    openWorkspace,
    openFolder,
    openStarter,
    finishOnboarding,
    pickOnboardingFolder,
    inspectFiles,
    treeRequest,
    setTreeRequest,
    newNotebookHere,
  };
}

export type FolderActions = ReturnType<typeof useFolderActions>;
