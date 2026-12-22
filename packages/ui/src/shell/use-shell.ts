import { toast } from "sonner";
import { useRevisions } from "../components/revisions/use-revisions";
import { usePackages } from "../hooks/use-packages";
import { useRustCache } from "../hooks/use-rust-cache";
import { useUpdateCheck } from "../hooks/use-update-check";
import { useVariables } from "../hooks/use-variables";
import { useI18n } from "../i18n";
import type { UserPreferences } from "../ports";
import type { ActiveRoute } from "./notebook-helpers";
import { useAutoSave } from "./use-auto-save";
import { useCellEditing } from "./use-cell-editing";
import { useCellRunner } from "./use-cell-runner";
import { useEnvironment } from "./use-environment";
import { useFavorites } from "./use-favorites";
import { useFolderActions } from "./use-folder-actions";
import { useKernelSecrets } from "./use-kernel-secrets";
import { useNotebookSession } from "./use-notebook-session";
import { useNotebookState } from "./use-notebook-state";
import { useQuitGuard } from "./use-quit-guard";
import { useRecentWorkspaces } from "./use-recent-workspaces";
import { useShellLayout } from "./use-shell-layout";
import { useShellNavigation } from "./use-shell-navigation";
import { useShellTheme } from "./use-shell-theme";
import { useShortcuts } from "./use-shortcuts";
import { useStartup } from "./use-startup";
import { useTrust } from "./use-trust";
import { useWorkspaceConfig } from "./use-workspace-config";
import { useWorkspaceFiles } from "./use-workspace-files";

/**
 * Wires the shell's hooks together, each owning one piece of state; the order of the calls is the order their
 * effects run in. Also registers the keyboard shortcuts.
 */
export function useShell({
  userPrefs,
  updateUserPrefs,
  prefsLoaded,
}: {
  userPrefs: UserPreferences;
  updateUserPrefs: (patch: Partial<UserPreferences>) => void;
  prefsLoaded: boolean;
}) {
  const { t } = useI18n();
  const nav = useShellNavigation();
  const { route, setRoute, bumpRevisions } = nav;
  const notebook = useNotebookState();
  const { doc, docRef, setDoc, setDirty, activeCellLanguage } = notebook;
  // Without an open notebook the notebook route falls back to the welcome screen.
  const view: ActiveRoute = route === "notebook" && !doc ? "welcome" : route;
  const layout = useShellLayout(view);
  const theme = useShellTheme(updateUserPrefs);
  const { files, refreshFiles } = useWorkspaceFiles(docRef, setDirty);
  const env = useEnvironment({ docRef, refreshFiles, openDoctor: () => setRoute("doctor") });
  const { status, trusted, refreshStatus } = env;
  const variables = useVariables(trusted, status?.workspace_dir);
  const rustCache = useRustCache(activeCellLanguage === "rust");
  const secrets = useKernelSecrets(status?.kernel_ready, refreshStatus, variables.refresh);
  const recent = useRecentWorkspaces(route);
  const packages = usePackages({
    doc,
    setDoc,
    markDirty: () => setDirty(true),
    prefs: userPrefs,
    activeLanguage: activeCellLanguage,
    trusted,
  });
  const session = useNotebookSession({
    notebook,
    refreshFiles,
    refreshStatus,
    refreshVariables: variables.refresh,
    clearVariables: variables.clear,
    syncPackages: packages.syncFor,
    setRoute,
    bumpRevisions,
  });
  const { save } = session;
  useAutoSave({ enabled: userPrefs.autoSave, trusted, files, notebook, bumpRevisions });
  const folderOpen = !!status?.workspace_dir;
  const folder = useFolderActions({
    doc,
    session,
    folderOpen,
    refreshFiles,
    refreshStatus,
    refreshWorkspaces: recent.refreshWorkspaces,
    setLeftOpen: layout.setLeftOpen,
  });
  const startup = useStartup({ route, setRoute, setStatus: env.setStatus, showOpened: session.showOpened, docRef });
  const config = useWorkspaceConfig({ workspaceDir: status?.workspace_dir, route, files, userPrefs });
  const updates = useUpdateCheck(prefsLoaded && userPrefs.checkForUpdatesOnStartup);
  const revisions = useRevisions(doc?.path, nav.revisionsVersion);
  const runner = useCellRunner(doc, notebook.activeCellId);
  const cells = useCellEditing(setDoc, setDirty);
  const favorites = useFavorites(userPrefs, updateUserPrefs);
  const trust = useTrust(status, refreshStatus);
  const quit = useQuitGuard(save);

  useShortcuts(
    {
      palette: () => nav.setPaletteOpen((v) => !v),
      secrets: () => setRoute("secrets"),
      settings: () => setRoute("settings"),
      theme: theme.toggleDark,
      save: () => void save(),
      saveAs: () => void save(true),
      newNotebook: folder.newNotebookHere,
      openNotebook: session.openDialog,
      interrupt: runner.interrupt,
      find: () => view === "notebook" && nav.setFindMode("find"),
      replace: () => view === "notebook" && nav.setFindMode("replace"),
    },
    () => nav.setPaletteOpen(false),
  );

  const openNotebookFirst = () => toast.info(t("app.openNotebookFirst"));
  const commands = {
    save: () => (doc ? void save() : openNotebookFirst()),
    saveAs: () => (doc ? void save(true) : openNotebookFirst()),
    runAll: () => (view === "notebook" ? void runner.runAll() : openNotebookFirst()),
  };
  const afterRun = (ok: boolean) => {
    runner.setLastRun({ at: new Date(), ok });
    void refreshStatus();
    // A run can build crates into the shared cache.
    void rustCache.refresh();
    if (ok) void variables.refresh();
  };
  // The open notebook and the starred paths follow a renamed or moved file.
  const followPath = (from: string, to: string) => {
    session.followPath(from, to);
    favorites.followPath(from, to);
    void refreshFiles();
  };

  return {
    view,
    nav,
    notebook,
    layout,
    theme,
    files,
    env,
    variables,
    rustCache,
    secrets,
    recent,
    packages,
    session,
    folder,
    folderOpen,
    startup,
    config,
    updates,
    revisions,
    runner,
    cells,
    favorites,
    trust,
    quit,
    commands,
    afterRun,
    followPath,
    // Nothing to browse or run yet: the file list and the status bar would only be noise.
    emptyShell: status !== null && !status.workspace_dir && !doc,
  };
}
