import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import {
  ChevronDown,
  Cpu,
  FileText,
  FileX,
  KeyRound,
  LogOut,
  Lock,
  Moon,
  PanelLeft,
  PanelRight,
  Play,
  Save,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Square,
  Sun,
  X,
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./primitives/dropdown-menu";
import { toast } from "sonner";
import { BrandMonogram } from "./components/BrandMonogram";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { CommandPalette } from "./components/CommandPalette";
import { InspectorDrawer } from "./components/InspectorDrawer";
import { FindReplaceBar } from "./components/FindReplaceBar";
import { StatusBar } from "./components/StatusBar";
import { ResizeHandle } from "./components/ResizeHandle";
import { DraftNotice } from "./components/DraftNotice";
import { RestrictedBanner } from "./components/RestrictedBanner";
import { SidebarStart } from "./components/SidebarStart";
import { moveItem } from "./components/cells/reorder";
import { WorkspaceTreePanel } from "./components/sidebar/WorkspaceTreePanel";
import { TransportProvider, useTransport } from "./context/transport-context";
import { schedulePostPaintPrewarm } from "./lib/bootstrap";
import {
  clampWidth,
  fitWidths,
  layoutStore,
  maxWidth,
  MIN_SIDEBAR,
  useSavedWidths,
  useViewportWidth,
  type Side,
} from "./lib/layout-store";
import { languageStatuses, type LanguageId } from "./lib/language-status";
import { themeStore, useDark, useThemeMode } from "./lib/theme-store";
import { shortcutLabel, shortcutOf, type ShortcutId } from "./lib/shortcuts";
import { languageItems, useAutoConfigure } from "./hooks/use-auto-configure";
import { useRustCache } from "./hooks/use-rust-cache";
import { useWorkspaceWatch } from "./hooks/use-workspace-watch";
import type {
  CachedCellOutput,
  Cell,
  Dependency,
  DependencyLanguage,
  DoctorCheck,
  EcosystemStatus,
  KernbookTransport,
  KernelDescriptor,
  NotebookDocument,
  OpenedNotebook,
  PinMode,
  RecentWorkspace,
  RuntimeStatusSummary,
  UpdateCheckResult,
  UserPreferences,
  VariableInfo,
  WorkspaceManifest,
  WorkspaceFile,
} from "./ports";
import { Badge } from "./primitives/badge";
import { Button } from "./primitives/button";
import { Kbd } from "./primitives/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "./primitives/tooltip";
import { Toaster } from "./primitives/sonner";
import { DoctorView } from "./views/DoctorView";
import { RevisionsView } from "./views/RevisionsView";
import { useRevisions } from "./components/revisions/use-revisions";
import { NotebookView, type NewCellKind } from "./views/NotebookView";
import { OnboardingView, type OnboardingFinish } from "./views/OnboardingView";
import { RuntimesView } from "./views/RuntimesView";
import { RuntimeChecklist } from "./components/onboarding/RuntimeChecklist";
import { SecretsView } from "./views/SecretsView";
import { SettingsView } from "./views/SettingsView";
import { GitSyncTrigger } from "./components/git/GitSyncTrigger";
import { Segmented } from "./components/settings/kit";
import { UpdateBanner } from "./components/updates/UpdateBanner";
import { SidebarHeader } from "./components/sidebar/SidebarHeader";
import { FavoritesList } from "./components/sidebar/FavoritesList";
import { I18nProvider, translate, useI18n } from "./i18n";
import { PreferencesProvider } from "./lib/preferences-context";
import { emptyManifest, isIgnored } from "./lib/manifest-filter";
import { defaultUserPreferences, parseUserPreferences } from "./lib/preferences";
import {
  DEPENDENCY_LANGUAGES,
  hasPackageCells,
  notebookDependencies,
  removeDependency,
  upsertDependency,
  versionLabel,
  withDependencies,
} from "./lib/dependencies";
import { followPreferences } from "./theme/apply";
import { currentPlatform } from "./lib/platform";
import { cellsToRun, type RunScope } from "./lib/run-scope";
import { WelcomeView } from "./views/WelcomeView";

export type ActiveRoute =
  | "notebook"
  | "runtimes"
  | "secrets"
  | "doctor"
  | "git"
  | "settings"
  | "onboarding"
  | "welcome";

const basename = (path: string) => path.split("/").filter(Boolean).pop() ?? "";

function newCell(kind: NewCellKind): Cell {
  const id = crypto.randomUUID();
  if (kind === "markdown") return { kind, id, source: "" };
  return {
    kind: "code",
    id,
    language: kind,
    source: "",
    execution_count: null,
  };
}

/** The `#`, `##` and `###` headings of a note (Markdown cells hold no fenced blocks, so no code to skip). */
function markdownHeadings(source: string): { label: string; level: 1 | 2 | 3 }[] {
  return source.split("\n").flatMap((line) => {
    const m = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    return m ? [{ label: m[2], level: m[1].length as 1 | 2 | 3 }] : [];
  });
}

/** The saved Settings document; an install that predates it starts from its old dark / motion / width flags. */
async function loadUserPreferences(transport: KernbookTransport): Promise<UserPreferences> {
  const saved = await transport.getUserPreferences();
  if (saved !== null) return parseUserPreferences(saved, navigator.language);
  const legacy = await transport.getPreferences().catch(() => null);
  const migrated = parseUserPreferences(legacy ? JSON.stringify(legacy) : null, navigator.language);
  if (!themeStore.chosen()) return migrated;
  const mode = themeStore.mode();
  return { ...migrated, themeMode: mode === "system" ? "auto" : mode };
}

/** The themed tooltip of a title bar button: its name and shortcut, under the button. */
function ShortcutTip({ label, keys, children }: { label: string; keys: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="bottom">
        {label}
        <Kbd>{keys}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}

export function KernbookApp({ transport }: { transport: KernbookTransport }) {
  const [userPrefs, setUserPrefs] = useState<UserPreferences>(() => defaultUserPreferences(navigator.language));
  // Settings are applied to the page only once loaded, so the defaults never overwrite a saved theme.
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  // The shortcut handler outlives renders, so it reads the latest preferences through a ref.
  const prefsRef = useRef(userPrefs);
  useEffect(() => {
    loadUserPreferences(transport).then(
      (loaded) => {
        prefsRef.current = loaded;
        setUserPrefs(loaded);
        setPrefsLoaded(true);
      },
      () => setPrefsLoaded(true),
    );
  }, [transport]);
  useEffect(() => {
    if (prefsLoaded) return followPreferences(document.documentElement, userPrefs);
  }, [prefsLoaded, userPrefs]);
  const updateUserPrefs = useCallback(
    (patch: Partial<UserPreferences>) => {
      const next = { ...prefsRef.current, ...patch };
      prefsRef.current = next;
      setUserPrefs(next);
      transport
        .setUserPreferences(JSON.stringify(next))
        .catch((err) => toast.error(translate(prefsRef.current.locale, "app.prefsSaveFailed", { error: String(err) })));
    },
    [transport],
  );
  return (
    <TransportProvider transport={transport}>
      <I18nProvider locale={userPrefs.locale}>
        <PreferencesProvider prefs={userPrefs}>
          <KernbookShell userPrefs={userPrefs} updateUserPrefs={updateUserPrefs} prefsLoaded={prefsLoaded} />
          <Toaster position="bottom-right" />
        </PreferencesProvider>
      </I18nProvider>
    </TransportProvider>
  );
}

/** How long the notebook must sit unchanged before auto-save writes it. */
const AUTOSAVE_DELAY_MS = 1500;

function KernbookShell({
  userPrefs,
  updateUserPrefs,
  prefsLoaded,
}: {
  userPrefs: UserPreferences;
  updateUserPrefs: (patch: Partial<UserPreferences>) => void;
  prefsLoaded: boolean;
}) {
  const { t, locale } = useI18n();
  const transport = useTransport();
  // The current page and the pages visited before it, newest last, for the title bar's Back button.
  const [route, setRoute] = useState<ActiveRoute>("welcome");
  // Bumped by the Git page after a commit, sync or branch switch so the title bar pill re-reads the status.
  const [gitVersion, setGitVersion] = useState(0);
  // Bumped whenever a revision may have been recorded, so the history lists read again.
  const [revisionsVersion, setRevisionsVersion] = useState(0);
  const bumpRevisions = () => setRevisionsVersion((v) => v + 1);
  // The revision the Inspector asked the history page to open on.
  const [historyTarget, setHistoryTarget] = useState<number | null>(null);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [doc, setDoc] = useState<NotebookDocument | null>(null);
  // Runs cached for the cells of the notebook just opened, by cell id.
  const [cachedOutputs, setCachedOutputs] = useState<Record<string, CachedCellOutput>>({});
  const [workspaces, setWorkspaces] = useState<RecentWorkspace[]>([]);
  const [files, setFiles] = useState<WorkspaceFile[]>([]);
  const [status, setStatus] = useState<RuntimeStatusSummary | null>(null);
  const [checks, setChecks] = useState<DoctorCheck[]>([]);
  // Null until the first discovery answers.
  const [kernels, setKernels] = useState<KernelDescriptor[] | null>(null);
  const [checking, setChecking] = useState(false);
  // Edits since the notebook was opened or saved.
  const [dirty, setDirty] = useState(false);
  // Action waiting for the user to confirm discarding unsaved edits.
  // Trusting a broad folder (home, Downloads, /tmp) waits for a second confirmation.
  const [broadTrustAsk, setBroadTrustAsk] = useState(false);
  // The code cell the user last focused: the Inspector shows what is relevant to its language.
  const [activeCellId, setActiveCellId] = useState("");
  const [pendingDiscard, setPendingDiscard] = useState<(() => void) | null>(null);
  // The host decides per folder; Restricted Mode until it has said so.
  const trusted = status?.trusted ?? false;
  const savedWidths = useSavedWidths();
  const viewport = useViewportWidth();
  const themeMode = useThemeMode();
  const dark = useDark();
  // Settings own the theme; applying them updates the theme store.
  const toggleDark = useCallback(
    () => updateUserPrefs({ themeMode: themeStore.dark() ? "light" : "dark" }),
    [updateUserPrefs],
  );
  // The native window chrome follows the mode, including `system`.
  useEffect(() => {
    transport.setWindowTheme(themeMode).catch(() => {});
  }, [transport, themeMode]);

  const refreshFiles = useCallback(
    () => transport.listWorkspaceFiles().then(setFiles, () => setFiles([])),
    [transport],
  );
  // Refresh after a change made outside the app. Only the list is replaced: the open notebook and its
  // unsaved edits are left alone, except that a file removed from disk is flagged unsaved so Save restores it.
  const docRef = useRef(doc);
  docRef.current = doc;
  const syncedPathRef = useRef<string | null>(null);
  const [packageStatuses, setPackageStatuses] = useState<EcosystemStatus[]>([]);
  const filesRef = useRef(files);
  filesRef.current = files;
  const syncFilesFromDisk = useCallback(() => {
    transport.listWorkspaceFiles().then((next) => {
      const open = docRef.current?.path;
      const removed =
        open &&
        filesRef.current.some((f) => f.path === open) &&
        !next.some((f) => f.path === open);
      setFiles(next);
      if (removed) {
        setDirty(true);
        toast.warning(`${basename(open)} was removed from disk. Save to restore it.`);
      }
    }, () => {});
  }, [transport]);
  useWorkspaceWatch(transport, syncFilesFromDisk);
  const refreshWorkspaces = useCallback(
    () => transport.listRecentWorkspaces().then(setWorkspaces, () => setWorkspaces([])),
    [transport],
  );
  const refreshStatus = useCallback(
    () => transport.getRuntimeStatus().then(setStatus, () => setStatus(null)),
    [transport],
  );

  // Tables and kernel variables for the Inspector; the latest request wins when several overlap.
  const [variables, setVariables] = useState<VariableInfo[]>([]);
  const [variablesLoading, setVariablesLoading] = useState(false);
  const variablesRequest = useRef(0);
  // Until a cell is focused, the first code cell counts as the active one.
  const activeCell =
    doc?.cells.find((c) => c.id === activeCellId) ?? doc?.cells.find((c) => c.kind === "code");
  const activeCellLanguage = activeCell?.kind === "code" ? activeCell.language : undefined;
  const rustCache = useRustCache(activeCellLanguage === "rust");
  // Clears the list right away and ignores a request that was already in flight.
  const clearVariables = useCallback(() => {
    variablesRequest.current += 1;
    setVariables([]);
    setVariablesLoading(false);
  }, []);
  const refreshVariables = useCallback(async () => {
    const request = ++variablesRequest.current;
    if (!trusted) {
      setVariables([]);
      setVariablesLoading(false);
      return;
    }
    setVariablesLoading(true);
    const found = await transport.listVariables().catch(() => []);
    if (request !== variablesRequest.current) return;
    setVariables(found);
    setVariablesLoading(false);
  }, [transport, trusted]);
  // A new workspace or a change of trust starts from a different set of tables and kernels.
  useEffect(() => {
    void refreshVariables();
  }, [refreshVariables, status?.workspace_dir]);

  // A secret changed while a kernel runs: it keeps the old environment until it restarts.
  const [secretsStale, setSecretsStale] = useState(false);
  useEffect(() => {
    if (!status?.kernel_ready) setSecretsStale(false);
  }, [status?.kernel_ready]);

  const restartKernelForSecrets = useCallback(
    () =>
      transport.restartKernel().then(
        () => {
          setSecretsStale(false);
          toast.success(t("app.kernelRestarted"));
          return Promise.all([refreshStatus(), refreshVariables()]);
        },
        (err) => toast.error(String(err)),
      ),
    [transport, refreshStatus, refreshVariables],
  );

  const refreshChecks = useCallback(() => {
    setChecking(true);
    transport
      .runDoctor()
      .then(setChecks, (err) => toast.error(String(err)))
      .finally(() => setChecking(false));
  }, [transport]);

  const refreshKernels = useCallback(
    () => transport.discoverKernels().then(setKernels, () => setKernels([])),
    [transport],
  );

  const recheckEnvironment = useCallback(() => {
    refreshChecks();
    void refreshKernels();
  }, [refreshChecks, refreshKernels]);

  // After Auto-Configure, re-run Doctor, the kernel status and the pool's Rust check, so every page shows the new state.
  const afterSetup = useCallback(() => {
    refreshChecks();
    void refreshKernels();
    void refreshStatus();
    const languages = [...new Set(docRef.current?.cells.flatMap((c) => (c.kind === "code" ? [c.language] : [])) ?? [])];
    void transport.triggerPostPaintPrewarm(languages).catch(() => {});
  }, [transport, refreshChecks, refreshKernels, refreshStatus]);
  const setup = useAutoConfigure(afterSetup);

  useEffect(() => {
    void refreshFiles();
    void refreshStatus();
    refreshChecks();
    void refreshKernels();
  }, [refreshFiles, refreshStatus, refreshChecks, refreshKernels]);

  // Home lists the recent workspaces, which change whenever a folder is opened.
  useEffect(() => {
    if (route === "welcome") void refreshWorkspaces();
  }, [route, refreshWorkspaces]);

  // Nothing is drawn until the host has answered: the notebook left open at the last quit is reopened, and a
  // first launch with no folder goes to the setup screen, without either flashing the wrong screen first.
  const [booted, setBooted] = useState(false);
  const [defaultFolder, setDefaultFolder] = useState("");
  useEffect(() => {
    transport.getDefaultFolder().then(setDefaultFolder, () => {});
  }, [transport]);
  // Home offers to open `welcome.md` or to create it: it asks again whenever Home shows or the folder changes.
  const [starterExists, setStarterExists] = useState<boolean>();
  useEffect(() => {
    if (route === "welcome") transport.starterExists().then(setStarterExists, () => {});
  }, [transport, route, defaultFolder]);
  const chooseDefaultFolder = () =>
    transport.chooseDefaultFolder().then(
      (picked) => {
        if (picked) setDefaultFolder(picked.path);
        return picked;
      },
      (err) => {
        toast.error(String(err));
        return null;
      },
    );
  useEffect(() => {
    const answer = <T,>(task: Promise<T>) => task.then((value) => value, () => undefined);
    void Promise.all([
      answer(transport.getRuntimeStatus()),
      answer(transport.getOnboardingCompleted()),
      answer(transport.restoreSession()),
    ]).then(([first, completed, restored]) => {
      if (first) setStatus(first);
      if (restored) showOpened(restored);
      else if (first && !first.workspace_dir && completed === false) setRoute("onboarding");
      setBooted(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once at startup
  }, [transport]);

  // The open folder's `.kernbook`, read again after each navigation so edits made in Settings apply.
  const [manifest, setManifest] = useState<WorkspaceManifest | null>(null);
  const manifestRoot = status?.workspace_dir ?? "";
  useEffect(() => {
    if (!manifestRoot) {
      setManifest(null);
      return;
    }
    let live = true;
    transport.readWorkspaceManifest().then(
      (read) => live && setManifest(read?.manifest ?? null),
      () => live && setManifest(null),
    );
    return () => {
      live = false;
    };
  }, [transport, manifestRoot, route]);
  // The workspace's display name lives in `.kernbook`; the folder keeps its name on disk. A manifest that
  // exists but cannot be read is never overwritten.
  const renameWorkspace = (name: string) =>
    guard(
      transport.readWorkspaceManifest().then(async (read) => {
        if (read && !read.manifest) return toast.error(t("tree.renameWorkspaceFailed"));
        const base = read?.manifest ?? emptyManifest();
        const next = { ...base, workspace: { ...base.workspace, name } };
        const result = await transport.writeWorkspaceManifest(next);
        if (result.ok) setManifest(next);
        else toast.error(t("tree.renameWorkspaceFailed"));
      }),
    );
  const ignorePaths = manifest?.workspace.ignore_paths ?? [];
  const visibleFiles = files.filter((f) => !isIgnored(manifestRoot, f.path, ignorePaths));
  // The manifest's default language wins over the personal one inside its folder.
  const effectivePrefs: UserPreferences = {
    ...userPrefs,
    defaultCellLanguage: manifest?.workspace.default_language ?? userPrefs.defaultCellLanguage,
  };

  // One quiet, read-only release check at startup; every failure stays silent.
  const [update, setUpdate] = useState<UpdateCheckResult | null>(null);
  const [dismissedUpdate, setDismissedUpdate] = useState<string | null>(null);
  const checkUpdatesOnStartup = userPrefs.checkForUpdatesOnStartup;
  useEffect(() => {
    if (!prefsLoaded || !checkUpdatesOnStartup) return;
    transport.checkForUpdates().then(setUpdate, () => {});
  }, [transport, prefsLoaded, checkUpdatesOnStartup]);

  // The pre-warm waits until the UI is up, so it never competes with the first paint.
  useEffect(() => {
    if (!booted) return;
    return schedulePostPaintPrewarm(transport, () => [
      ...new Set(docRef.current?.cells.flatMap((c) => (c.kind === "code" ? [c.language] : [])) ?? []),
    ]);
  }, [transport, booted]);

  const showOpened = ({ cached_outputs, ...opened }: OpenedNotebook, navigate = true) => {
    clearVariables();
    syncedPathRef.current = opened.path;
    syncDependencies(opened.path, notebookDependencies(opened)).catch((err) => toast.error(String(err)));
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

  const guard = (task: Promise<unknown>) => task.catch((err) => toast.error(String(err)));

  // Only one notebook lives in memory, so replacing it asks first when it has unsaved edits.
  const discardable = (action: () => void) => (dirty ? setPendingDiscard(() => action) : action());

  const openDialog = () =>
    discardable(() =>
      void guard(transport.openNotebookDialog().then((opened) => opened && showOpened(opened))),
    );
  const openFile = (path: string) =>
    path === doc?.path
      ? setRoute("notebook")
      : discardable(() => void guard(transport.loadNotebook(path).then(showOpened)));
  // A branch switch rewrote the files on disk: read the open notebook again, or close it if that branch lacks it.
  const reloadAfterBranchSwitch = () => {
    const path = doc?.path;
    if (!path) return;
    transport.loadNotebook(path).then(
      (opened) => showOpened(opened, false),
      () => {
        closeNotebook();
        setRoute("git");
      },
    );
  };
  // Makes the notebook file hold a revision, then shows the notebook as it now is.
  const handleRestoreRevision = async (revisionId: number) => {
    if (!doc?.path) return;
    const opened = await transport.restoreRevision(doc.path, revisionId);
    showOpened(opened, false);
    bumpRevisions();
    toast.success(t("revisions.restored", { name: basename(doc.path) }));
  };
  const revisions = useRevisions(doc?.path, revisionsVersion);
  const removeRecentWorkspace = (path: string) =>
    guard(transport.removeRecentWorkspace(path).then(refreshWorkspaces));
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

  const newNotebook = () =>
    discardable(() => {
      clearVariables();
      void transport.stopKernel().catch(() => {});
      syncedPathRef.current = "";
      syncDependencies("", []).catch(() => {});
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

  // With a folder open a new notebook is a file of that folder, named in the tree; without one it is a draft.
  const [treeRequest, setTreeRequest] = useState<{ kind: "notebook" | "folder"; id: number } | null>(null);
  const askTree = (kind: "notebook" | "folder") => {
    setLeftOpen(true);
    setTreeRequest({ kind, id: Date.now() });
  };
  const folderOpen = !!status?.workspace_dir;
  const newNotebookHere = () => (folderOpen ? askTree("notebook") : newNotebook());

  const closeNotebook = () =>
    discardable(() => {
      clearVariables();
      void transport.stopKernel().catch(() => {});
      void transport.closeNotebook().catch(() => {});
      syncedPathRef.current = null;
      syncDependencies("", []).catch(() => {});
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
    [doc, transport, refreshFiles, refreshStatus],
  );

  // In a trusted workspace an edited notebook that has its file is written once the edits pause. A file removed
  // from disk is left alone, since the warning asks the user to save it back on purpose.
  const autoSave = userPrefs.autoSave;
  useEffect(() => {
    if (!autoSave || !trusted || !dirty || !doc?.path || !files.some((f) => f.path === doc.path)) return;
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
  }, [autoSave, trusted, dirty, doc, files, transport, t]);

  // Run All walks the code cells in order through the runners the cells registered.
  const runners = useRef(new Map<string, () => Promise<boolean>>());
  const cancelRun = useRef(false);
  const [runningAll, setRunningAll] = useState(false);

  const registerRun = useCallback(
    (id: string, run: (() => Promise<boolean>) | null) => {
      if (run) runners.current.set(id, run);
      else runners.current.delete(id);
    },
    [],
  );

  const interrupt = useCallback(() => {
    cancelRun.current = true;
    transport.interruptKernel().then(
      () => toast.info(t("app.interruptSent")),
      (err) => toast.error(String(err)),
    );
  }, [transport]);

  const runAll = async (scope: RunScope = "all") => {
    if (!doc || runningAll) return;
    cancelRun.current = false;
    setRunningAll(true);
    for (const cell of cellsToRun(doc.cells, activeCellId, scope)) {
      if (cancelRun.current) break;
      if (cell.kind !== "code") continue;
      // Stops at the first cell that fails or has no runner.
      if (!(await runners.current.get(cell.id)?.())) break;
    }
    setRunningAll(false);
  };

  // The key handler is registered once and reads the latest actions through a ref.
  const shortcutActions: Record<ShortcutId, () => void> = {
    palette: () => setPaletteOpen((v) => !v),
    secrets: () => setRoute("secrets"),
    settings: () => setRoute("settings"),
    theme: toggleDark,
    save: () => void save(),
    saveAs: () => void save(true),
    newNotebook: newNotebookHere,
    openNotebook: openDialog,
    interrupt,
    find: () => view === "notebook" && setFindMode("find"),
    replace: () => view === "notebook" && setFindMode("replace"),
  };
  const shortcutActionsRef = useRef(shortcutActions);
  shortcutActionsRef.current = shortcutActions;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const id = shortcutOf(e);
      if (!id) return;
      e.preventDefault();
      if (e.repeat) return;
      // Every shortcut but the palette's own closes an open palette first.
      if (id !== "palette") setPaletteOpen(false);
      shortcutActionsRef.current[id]();
    };
    // Capture phase: the editor must never swallow a shortcut.
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, []);

  // Closing the window or quitting (⌘Q) always asks first; the host only closes after `quitApp`.
  const [quitAsk, setQuitAsk] = useState(false);
  useEffect(() => {
    transport.setCloseHandler(() => setQuitAsk(true));
    return () => transport.setCloseHandler(null);
  }, [transport]);

  const handleToggleTrust = async (next: boolean, confirmBroad = false) => {
    if (next && status?.broad_workspace && !confirmBroad) {
      setBroadTrustAsk(true);
      return;
    }
    try {
      const ok = await transport.setWorkspaceTrust(next, confirmBroad);
      await refreshStatus();
      toast(ok ? t("app.trustedOn") : t("app.trustedOff"));
    } catch (err) {
      toast.error(String(err));
    }
  };

  const updateCells = (change: (cells: Cell[]) => Cell[]) => {
    setDoc((d) => (d ? { ...d, cells: change(d.cells) } : d));
    setDirty(true);
  };

  const handleUpdateCell = (id: string, patch: { source?: string; language?: string; readonly?: boolean }) =>
    updateCells((cells) =>
      cells.map((c) => {
        if (c.id !== id) return c;
        // A note has no language.
        return c.kind === "code" ? { ...c, ...patch } : { ...c, source: patch.source ?? c.source };
      }),
    );

  const handleInsertCell = (afterIndex: number, kind: NewCellKind) => {
    const cell = newCell(kind);
    updateCells((cells) => [
      ...cells.slice(0, afterIndex + 1),
      cell,
      ...cells.slice(afterIndex + 1),
    ]);
    return cell.id;
  };

  // A pasted or duplicated cell gets a fresh id: ids identify cells for the session's outputs and runs.
  const handlePasteCell = (afterIndex: number, cell: Cell) => {
    const copy = { ...cell, id: crypto.randomUUID() };
    updateCells((cells) => [...cells.slice(0, afterIndex + 1), copy, ...cells.slice(afterIndex + 1)]);
    return copy.id;
  };

  const [settingsSection, setSettingsSection] = useState<"general" | "editor">("general");
  // Settings opened any other way starts on General again.
  useEffect(() => {
    if (route !== "settings") setSettingsSection("general");
  }, [route]);
  const openEditorSettings = () => {
    setSettingsSection("editor");
    setRoute("settings");
  };


  const toggleFavorite = (path: string) => {
    const favorites = userPrefs.favoriteNotebooks;
    updateUserPrefs({ favoriteNotebooks: favorites.includes(path) ? favorites.filter((p) => p !== path) : [...favorites, path] });
  };

  const [findMode, setFindMode] = useState<"find" | "replace" | null>(null);
  const [lastRun, setLastRun] = useState<{ at: Date; ok: boolean } | null>(null);
  // A request to show one inspector tab; `at` makes the same tab requestable twice.
  const [inspectorTab, setInspectorTab] = useState<{ tab: string; at: number } | null>(null);
  const showInspectorTab = (tab: string) => {
    setRightOpen(true);
    setInspectorTab({ tab, at: Date.now() });
  };

  const handleReorder = (from: number, to: number) => updateCells((cells) => moveItem(cells, from, to));

  const handleChangePin = (id: string, pin: PinMode | null) =>
    updateCells((cells) => cells.map((c) => (c.kind === "code" && c.id === id ? { ...c, pin } : c)));

  const handleDeleteCell = (id: string) => updateCells((cells) => cells.filter((c) => c.id !== id));

  // Hands the notebook's packages to the host. Crates load into the Rust kernel right away and the other
  // ecosystems install in the background; their progress arrives as status events.
  const syncDependencies = (path: string, dependencies: Dependency[], force = false) =>
    transport.syncDependencies(path, dependencies, userPrefs.jsPackageManager, force).then((result) => {
      setPackageStatuses(result.statuses);
      if (result.restartRequired) toast.warning(t("app.restartForCrates"));
    });

  const changeDependencies = (dependencies: Dependency[], done: string) => {
    if (!doc) return;
    syncedPathRef.current = doc.path;
    toast.promise(syncDependencies(doc.path, dependencies), {
      loading: t("app.updatingPackages"),
      success: () => {
        setDoc((d) => d && withDependencies(d, dependencies));
        setDirty(true);
        return done;
      },
      error: (err) => String(err),
    });
  };

  const handleSavePackage = (entered: Dependency, replacing?: Dependency) => {
    if (!doc) return;
    // A crate needs a version requirement; `*` means any.
    const dependency = entered.language === "rust" && entered.version === "" ? { ...entered, version: "*" } : entered;
    const current = notebookDependencies(doc);
    const name = dependency.language === "go" && dependency.module ? dependency.module : dependency.name;
    const existed = replacing !== undefined || current.some((d) => d.language === dependency.language && d.name === dependency.name);
    changeDependencies(
      upsertDependency(current, dependency, replacing),
      existed ? t("app.packageUpdated", { name }) : t("app.packageAdded", { name, version: versionLabel(dependency) }),
    );
  };

  const handleRemovePackage = (dependency: Dependency) =>
    doc &&
    changeDependencies(
      removeDependency(notebookDependencies(doc), dependency),
      t("app.packageRemoved", { name: dependency.name }),
    );

  // A notebook saved under a new name is another folder of packages: they install again for it.
  useEffect(() => {
    if (!doc || syncedPathRef.current === doc.path) return;
    syncedPathRef.current = doc.path;
    const dependencies = notebookDependencies(doc);
    if (dependencies.length > 0) syncDependencies(doc.path, dependencies).catch((err) => toast.error(String(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new path re-syncs
  }, [doc?.path]);

  // Install progress comes from the host while the user keeps working.
  useEffect(
    () =>
      transport.onDependencyStatusChanged((event) => {
        if (event.notebookPath === docRef.current?.path) setPackageStatuses(event.statuses);
      }),
    [transport],
  );

  const packagesPanel = (() => {
    if (!doc) return null;
    const dependencies = notebookDependencies(doc);
    if (dependencies.length === 0 && !hasPackageCells(doc)) return null;
    const active = DEPENDENCY_LANGUAGES.find((l) => l === activeCellLanguage);
    const fallback: DependencyLanguage = DEPENDENCY_LANGUAGES.find((l) => l === userPrefs.defaultCellLanguage) ?? "rust";
    return {
      trusted,
      dependencies,
      statuses: packageStatuses,
      manager: userPrefs.jsPackageManager,
      defaultLanguage: active ?? fallback,
      onSave: handleSavePackage,
      onRemove: handleRemovePackage,
      onRetry: () => void syncDependencies(doc.path, dependencies, true).catch((err) => toast.error(String(err))),
    };
  })();

  // Code cells are numbered like their editors, which skip the notes.
  let codeCount = 0;
  const outlineItems =
    doc?.cells.flatMap((c) =>
      c.kind === "code"
        ? [{ id: c.id, label: t("app.cellLabel", { n: ++codeCount, language: c.language.toUpperCase() }) }]
        : markdownHeadings(c.source).map((h, n) => ({ ...h, id: `${c.id}:${n}` })),
    ) ?? [];

  // Without an open notebook the notebook route falls back to the welcome screen.
  const view: ActiveRoute = route === "notebook" && !doc ? "welcome" : route;
  // Every page opens at its top, not at the scroll position the previous page left on the shared container.
  // The notebook stays mounted behind the other pages, so it gets back the offset it was left at.
  const mainRef = useRef<HTMLElement>(null);
  const notebookScroll = useRef(0);
  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = view === "notebook" ? notebookScroll.current : 0;
  }, [view]);
  // Configures one language, and opens Doctor where its steps and live log show; with nothing Auto-Configure
  // can run for it, Doctor still shows what is missing.
  const setUpLanguage = (id: LanguageId) => {
    // Each item keeps its own steps, shown on its own row; the cell and onboarding entry points chain by design.
    const items = languageItems(checks, id);
    if (items.length > 0) void setup.start(items);
    setRoute("doctor");
  };
  // Onboarding keeps its own screen: the run's progress and log show on the language's row.
  const setUpLanguageInPlace = (id: LanguageId) => {
    const items = languageItems(checks, id);
    if (items.length > 0) void setup.start(items);
    else setRoute("doctor");
  };
  const languages = languageStatuses({
    kernels,
    checks,
    checking,
    configuring: setup.run.running ? setup.run.language : null,
  });
  const isNotebook = view === "notebook";
  const showInspector = isNotebook && rightOpen;
  // Nothing to browse or run yet: the file list and the status bar would only be noise.
  // The first-launch screen stands alone: no file list and no search, the palette stays on its shortcut.
  const focusView = view === "onboarding";
  const sidebarOpen = leftOpen && !focusView;
  const emptyShell = status !== null && !status.workspace_dir && !doc;
  const open = { left: sidebarOpen, right: showInspector };
  const widths = fitWidths(savedWidths, open, viewport);
  const resize = (side: Side, width: number) =>
    layoutStore.set(side, clampWidth(side, width, widths, open, viewport));
  const workspaceName = manifest?.workspace.name || basename(status?.workspace_dir ?? "") || t("app.workspace");

  // Until the host has answered, a bare window: no shell and no screen that the answer could replace.
  if (!booted) {
    return (
      <div className="app-viewport flex flex-col bg-surface">
        <div data-tauri-drag-region className="h-11 shrink-0 border-b border-divider bg-surface-panel" />
        <div role="status" aria-label={t("app.loading")} className="flex flex-1 items-center justify-center">
          <BrandMonogram size={32} />
        </div>
      </div>
    );
  }

  return (
    <PreferencesProvider prefs={effectivePrefs}>
    <div className="app-viewport flex flex-col bg-surface text-on-surface font-sans antialiased overflow-hidden">
      {/* 1. Unified 44px macOS Titlebar */}
      <header
        data-tauri-drag-region
        className="h-11 shrink-0 bg-surface-panel border-b border-divider pl-22 pr-4 flex items-center justify-between gap-3 select-none"
      >
        {/* The sidebar width minus the 88px left padding, so the toggle ends on the sidebar edge;
           with the sidebar hidden it sits next to the logo. */}
        <div
          className={`flex shrink-0 items-center ${sidebarOpen ? "justify-between" : "gap-3"}`}
          style={sidebarOpen ? { width: widths.left - 88 } : undefined}
        >
          <Button
            variant="ghost"
            onClick={() => setRoute("welcome")}
            className="h-auto shrink-0 gap-1.5 p-0 hover:bg-transparent"
          >
            <BrandMonogram size={20} />
            <span className="text-[14px] font-medium tracking-tight text-on-surface">
              Kernbook
            </span>
          </Button>

          {!focusView && (
            <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setLeftOpen((v) => !v)}
              aria-label={t("app.toggleSidebar")}
              className="size-7 rounded-[6px] text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
            >
              <PanelLeft className="w-4 h-4" />
            </Button>
            </div>
          )}
        </div>

        {/* The empty middle stays a drag region; below lg the search moves to the right-hand icons. */}
        <div data-tauri-drag-region className="flex min-w-0 flex-1 justify-center">
          {!focusView && (
          <Button
            variant="outline"
            onClick={() => setPaletteOpen(true)}
            className="hidden h-7 w-full max-w-sm min-w-0 justify-between gap-2 rounded-full border-divider bg-surface px-3 text-xs font-normal text-on-surface-muted hover:border-outline hover:bg-surface lg:flex"
          >
            <span className="flex min-w-0 items-center gap-2">
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t("app.searchPlaceholder")}</span>
            </span>
            <Kbd>{shortcutLabel("palette")}</Kbd>
          </Button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!focusView && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setPaletteOpen(true)}
              aria-label={t("app.searchLabel")}
              className="size-7 rounded-[6px] text-on-surface-variant hover:bg-surface-hover hover:text-on-surface lg:hidden"
            >
              <Search className="w-4 h-4" />
            </Button>
          )}
          {isNotebook && (
            <>

          {doc && (
            <>
              {(dirty || !doc.path) && (
                <Badge className="hidden h-auto bg-amber-container px-2.5 py-1 text-[11px] text-on-amber-container xl:inline-flex">
                  {t("app.unsaved")}
                </Badge>
              )}
              <ShortcutTip label={t("app.save")} keys={shortcutLabel("save")}>
                <Button
                  variant="outline"
                  disabled={!dirty && !!doc.path}
                  onClick={() => void save()}
                  aria-label={t("app.save")}
                  className="h-7 rounded-full border-divider bg-surface-inset px-3 text-xs text-on-surface hover:border-outline hover:bg-surface-inset"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span className="hidden lg:inline">{t("app.save")}</span>
                </Button>
              </ShortcutTip>
              <ShortcutTip label={t("app.saveAs")} keys={shortcutLabel("saveAs")}>
                <Button
                  variant="ghost"
                  onClick={() => void save(true)}
                  className="hidden h-7 rounded-full px-2.5 text-xs text-on-surface-variant hover:bg-surface-hover hover:text-on-surface xl:inline-flex"
                >
                  {t("app.saveAs")}
                </Button>
              </ShortcutTip>
            </>
          )}

          {/* One pill split in two: both halves share its height, and a thin line separates them. */}
          <div className="flex h-7 items-stretch overflow-hidden rounded-full bg-primary">
          <Button
            disabled={!trusted}
            aria-label={runningAll ? t("app.stop") : t("app.runAllCells")}
            onClick={runningAll ? interrupt : () => void runAll()}
            className="h-full rounded-none bg-primary pr-2.5 pl-3 text-xs text-on-primary hover:bg-primary hover:opacity-90"
          >
            {runningAll ? (
              <Square className="w-3.5 h-3.5" />
            ) : trusted ? (
              <Play className="w-3.5 h-3.5" />
            ) : (
              <Lock className="w-3.5 h-3.5" />
            )}
            <span className="hidden lg:inline">{runningAll ? t("app.stop") : t("app.runAll")}</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={!trusted || runningAll}
              aria-label={t("app.runOptions")}
              className="inline-flex h-full items-center border-l border-on-primary/30 bg-primary pr-2 pl-1.5 text-on-primary outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-on-primary/60 focus-visible:ring-inset disabled:opacity-50"
            >
              <ChevronDown className="size-3.5" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-52 rounded-2xl">
              <DropdownMenuItem onClick={() => void runAll("all")}>{t("app.runAll")}</DropdownMenuItem>
              <DropdownMenuItem disabled={!activeCellId} onClick={() => void runAll("above")}>{t("app.runAbove")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void runAll("fromHere")}>{t("app.runFromHere")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          </div>
            </>
          )}

          {view === "onboarding" && (
            <Segmented
              label={t("onboarding.language")}
              value={userPrefs.locale}
              options={[
                { value: "en", label: "EN" },
                { value: "fr", label: "FR" },
              ]}
              onChange={(locale) => updateUserPrefs({ locale })}
            />
          )}
          {folderOpen && view !== "onboarding" && <GitSyncTrigger onOpen={() => { setHistoryTarget(null); setRoute("git"); }} active={view === "git"} refreshKey={gitVersion} />}

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleDark}
            aria-label={t("app.toggleTheme")}
            className="size-7 rounded-[6px] text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </Button>

          {isNotebook && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setRightOpen((v) => !v)}
            aria-label={t("app.toggleInspector")}
            className="size-7 rounded-[6px] text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
          >
            <PanelRight className="w-4 h-4" />
          </Button>
          )}
        </div>
      </header>

      {update && (
        <UpdateBanner
          update={update}
          platform={currentPlatform()}
          dismissedVersion={dismissedUpdate}
          onDismiss={setDismissedUpdate}
          onOpenUrl={(url) => void transport.openExternalUrl(url)}
        />
      )}

      {/* Trust applies to a folder: with none open there is nothing to restrict or trust. */}
      {!trusted && status?.workspace_dir && (
        <RestrictedBanner
          folder={status.workspace_dir}
          onInspect={inspectFiles}
          onTrust={() => void handleToggleTrust(true)}
        />
      )}

      {view === "notebook" && doc && !doc.path && (
        <DraftNotice folder={defaultFolder} onChooseFolder={() => void chooseDefaultFolder()} />
      )}

      {/* 2. Studio 3-Column Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {sidebarOpen && (
          <aside
            data-testid="sidebar-left"
            style={{ width: widths.left }}
            className="shrink-0 bg-surface-panel border-r border-divider flex flex-col justify-between select-none"
          >
            {emptyShell && (
              <SidebarStart
                workspaces={workspaces}
                onOpenWorkspace={(path) => void openWorkspace(path)}
                onOpenFolder={() => void openFolder()}
                onNewNotebook={newNotebook}
              />
            )}
            {!emptyShell && (
              <div className="p-3 flex flex-col gap-4 min-h-0 overflow-y-auto">
                <SidebarHeader
                  workspaceName={folderOpen ? workspaceName : undefined}
                  onNewNotebook={() => void newNotebookHere()}
                  onOpenFolder={() => void openFolder()}
                  onOpenFile={() => void openDialog()}
                />

                <FavoritesList
                  paths={userPrefs.favoriteNotebooks}
                  activePath={view === "notebook" ? (doc?.path ?? null) : null}
                  onOpen={(path) => void openFile(path)}
                />

                <nav aria-label={t("app.workspaceFiles")} className="flex flex-col gap-1">
                  {/* The open notebook, a draft and a file outside the folder included, keeps its own titled row while it is open. */}
                  {doc && (
                    <>
                      <h2 className="px-2.5 pb-1 text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">
                        {t("sidebar.openNotebook")}
                      </h2>
                      <NotebookRow
                        name={basename(doc.path) || t("app.untitled")}
                        active={view === "notebook"}
                        open
                        unsaved={dirty || !doc.path}
                        onOpen={() => setRoute("notebook")}
                        onClose={closeNotebook}
                      />
                    </>
                  )}
                  {status?.workspace_dir && (
                    // Remounted when the list of notebooks changes, so the app's own saves show up too.
                    <WorkspaceTreePanel
                      key={files.map((f) => f.path).join("|")}
                      ignorePaths={ignorePaths}
                      label={manifest?.workspace.name ?? undefined}
                      description={manifest?.workspace.description}
                      root={status.workspace_dir}
                      selectedPath={doc?.path ?? null}
                      onOpen={(path) => void openFile(path)}
                      createRequest={treeRequest}
                      favorites={userPrefs.favoriteNotebooks}
                      onToggleFavorite={toggleFavorite}
                      onRenameRoot={(name) => void renameWorkspace(name)}
                      onCreateRequestHandled={() => setTreeRequest(null)}
                      onPathChanged={(from, to) => {
                        // The open notebook follows its file; its cells and unsaved edits are untouched.
                        setDoc((d) =>
                          d && (d.path === from || d.path.startsWith(`${from}/`))
                            ? { ...d, path: to + d.path.slice(from.length) }
                            : d,
                        );
                        // A starred notebook stays starred under its new name or folder.
                        updateUserPrefs({
                          favoriteNotebooks: userPrefs.favoriteNotebooks.map((p) =>
                            p === from || p.startsWith(`${from}/`) ? to + p.slice(from.length) : p,
                          ),
                        });
                        void refreshFiles();
                      }}
                    />
                  )}
                </nav>
              </div>
            )}

            <div className="mt-auto p-3 border-t border-divider flex flex-col gap-1">
              {doc && (
                <SidebarBtn
                  active={findMode !== null && view === "notebook"}
                  onClick={() => {
                    setRoute("notebook");
                    setFindMode("replace");
                  }}
                  icon={<Search className="w-3.5 h-3.5" />}
                  label={t("shortcuts.replace")}
                  trailing={<Kbd>{shortcutLabel("find")}</Kbd>}
                />
              )}
              <SidebarBtn
                active={view === "runtimes"}
                onClick={() => setRoute("runtimes")}
                icon={<Cpu className="w-3.5 h-3.5" />}
                label={t("app.nav.runtimes")}
              />
              <SidebarBtn
                active={view === "secrets"}
                onClick={() => setRoute("secrets")}
                icon={<KeyRound className="w-3.5 h-3.5" />}
                label={t("app.nav.secrets")}
                trailing={<Kbd>{shortcutLabel("secrets")}</Kbd>}
              />
              <SidebarBtn
                active={view === "doctor"}
                onClick={() => setRoute("doctor")}
                icon={<ShieldCheck className="w-3.5 h-3.5" />}
                label={t("app.nav.doctor")}
              />
              <SidebarBtn
                active={view === "settings"}
                onClick={() => setRoute("settings")}
                icon={<Settings className="w-3.5 h-3.5" />}
                label={t("app.nav.settings")}
                trailing={<Kbd>{shortcutLabel("settings")}</Kbd>}
              />
            </div>
          </aside>
        )}
        {sidebarOpen && (
          <ResizeHandle
            side="left"
            label={t("app.resizeSidebar")}
            width={widths.left}
            min={MIN_SIDEBAR}
            max={maxWidth("left", widths, open, viewport)}
            onResize={(w) => resize("left", w)}
            onReset={() => layoutStore.reset("left")}
          />
        )}

        <main
          ref={mainRef}
          onScroll={(e) => {
            if (view === "notebook") notebookScroll.current = e.currentTarget.scrollTop;
          }}
          className="flex-1 bg-surface overflow-y-auto px-6 py-5"
        >
          {/* Stays mounted behind other views so cell outputs survive navigation. */}
          {doc && (
            <div hidden={view !== "notebook"}>
              {/* The find bar is pinned to the top of the scroll pane; the negative margins cancel main's padding so nothing shows above it. */}
              {findMode && (
                <div className="sticky -top-5 z-20 -mx-6 -mt-5 bg-surface px-6 pt-5 pb-4">
                  <FindReplaceBar
                    cells={doc.cells.map((c) => ({ id: c.id, source: c.source, readonly: c.kind === "code" && c.readonly }))}
                    withReplace={findMode === "replace"}
                    onReplace={(id, source) => handleUpdateCell(id, { source })}
                    onClose={() => setFindMode(null)}
                  />
                </div>
              )}
              <NotebookView
                trusted={trusted}
                doc={doc}
                cachedOutputs={cachedOutputs}
                fullWidth={userPrefs.canvasWidth === "full"}
                onUpdateCell={handleUpdateCell}
                onInsertCell={handleInsertCell}
                onDeleteCell={handleDeleteCell}
                onReorder={handleReorder}
                onChangePin={handleChangePin}
                onPasteCell={handlePasteCell}
                onOpenEditorSettings={openEditorSettings}
                onMirror={() => setRightOpen(true)}
                onFocusCell={setActiveCellId}
                onRunEnd={(ok) => {
                  setLastRun({ at: new Date(), ok });
                  void refreshStatus();
                  // A run can build crates into the shared cache.
                  void rustCache.refresh();
                  if (ok) void refreshVariables();
                }}
                registerRun={registerRun}
                onSetUpRuntime={setUpLanguage}
              />
            </div>
          )}
          {view === "runtimes" && (
            <RuntimesView
              trusted={trusted}
              kernels={kernels}
              onDiscover={refreshKernels}
              checks={checks}
              checklist={
                <RuntimeChecklist
                  statuses={languages}
                  checks={checks}
                  checking={checking}
                  setupRun={setup.run}
                  onCheck={recheckEnvironment}
                  onSetUp={setUpLanguageInPlace}
                  onOpenDoctor={() => setRoute("doctor")}
                  className="max-w-none"
                  pendingOnly
                  title={t("runtimes.setupTitle")}
                />
              }
              onKernelChange={() => {
                // A kernel started or restarted now has the current secrets; a stopped one has none.
                setSecretsStale(false);
                void refreshStatus();
                void refreshVariables();
              }}
            />
          )}
          {view === "secrets" && (
            <SecretsView
              workspace={status?.workspace_dir ?? ""}
              kernelStale={secretsStale && !!status?.kernel_ready}
              onSecretsChange={() => setSecretsStale(!!status?.kernel_ready)}
              onRestartKernel={restartKernelForSecrets}
            />
          )}
          {view === "git" && (
            <RevisionsView
              key={historyTarget ?? "none"}
              notebookPath={doc?.path || null}
              unsaved={!!doc && dirty}
              version={revisionsVersion}
              initialRevisionId={historyTarget}
              strategy={userPrefs.gitPullStrategy}
              onRestore={handleRestoreRevision}
              onRenamed={bumpRevisions}
              onGitChanged={() => {
                setGitVersion((v) => v + 1);
                bumpRevisions();
              }}
              onBranchSwitched={reloadAfterBranchSwitch}
            />
          )}
          {view === "doctor" && (
            <DoctorView
              checks={checks}
              loading={checking}
              onRerun={refreshChecks}
              setup={setup}
            />
          )}
          {view === "settings" && (
            <SettingsView
              key={settingsSection}
              initialSection={settingsSection}
              prefs={userPrefs}
              onUpdate={updateUserPrefs}
              workspacePath={status?.workspace_dir || null}
              onOpenSecrets={() => setRoute("secrets")}
              onReplayOnboarding={() => setRoute("onboarding")}
              trusted={trusted}
              onToggleTrust={(next) => void handleToggleTrust(next)}
              defaultFolder={defaultFolder}
              onChooseFolder={() => void chooseDefaultFolder()}
            />
          )}
          {view === "onboarding" && (
            <OnboardingView
              statuses={languages}
              checks={checks}
              checking={checking}
              setupRun={setup.run}
              onCheck={recheckEnvironment}
              onSetUp={setUpLanguageInPlace}
              onOpenDoctor={() => setRoute("doctor")}
              prefs={userPrefs}
              onUpdatePrefs={updateUserPrefs}
              defaultFolder={defaultFolder}
              onChangeFolder={chooseDefaultFolder}
              onPickFolder={pickOnboardingFolder}
              onFinish={finishOnboarding}
              paletteShortcut={shortcutLabel("palette")}
            />
          )}
          {view === "welcome" && (
            <WelcomeView
              workspaces={workspaces}
              onOpenWorkspace={(path) => void openWorkspace(path)}
              onRemoveWorkspace={(path) => void removeRecentWorkspace(path)}
              onOpenFolder={() => void openFolder()}
              onNewNotebook={newNotebookHere}
              onOpenNotebook={() => void openDialog()}
              onOpenStarter={openStarter}
              starterExists={starterExists}
              needsAttention={checks.some((c) => c.severity !== "ok")}
              onOpenDoctor={() => setRoute("doctor")}
              favorites={userPrefs.favoriteNotebooks}
              onOpenFavorite={(path) => void openFile(path)}
              shortcuts={{
                palette: shortcutLabel("palette"),
                newNotebook: shortcutLabel("newNotebook"),
                openNotebook: shortcutLabel("openNotebook"),
              }}
            />
          )}
        </main>

        {showInspector && doc && (
          <ResizeHandle
            side="right"
            label={t("app.resizeInspector")}
            width={widths.right}
            min={MIN_SIDEBAR}
            max={maxWidth("right", widths, open, viewport)}
            onResize={(w) => resize("right", w)}
            onReset={() => layoutStore.reset("right")}
          />
        )}
        {showInspector && doc && (
          <InspectorDrawer
            trusted={trusted}
            packages={packagesPanel}
            history={
              doc.path
                ? {
                    revisions,
                    onOpen: (id) => {
                      setHistoryTarget(id);
                      setRoute("git");
                    },
                  }
                : null
            }
            width={widths.right}
            activeCellLanguage={activeCellLanguage}
            cacheBytes={rustCache.bytes}
            onClearCache={() => void rustCache.clear()}
            variables={variables}
            variablesLoading={variablesLoading}
            onRefreshVariables={() => void refreshVariables()}
            outlineItems={outlineItems}
            tabRequest={inspectorTab}
          />
        )}
      </div>

      {!emptyShell && (
        <StatusBar
          notebook={isNotebook && !!doc}
          activeKernel={status?.active_kernel || null}
          kernelReady={!!status?.kernel_ready}
          defaultKernel={doc?.default_kernel ?? "rust"}
          onChangeKernel={(name) => {
            setDoc((d) => d && { ...d, default_kernel: name });
            setDirty(true);
          }}
          lastRun={lastRun}
          onShowVariables={() => showInspectorTab("variables")}
          onShowLogs={() => {
            const bar = document.querySelector('[data-testid="pinned-bar"]');
            if (bar) bar.scrollIntoView({ block: "end", behavior: "smooth" });
            else toast.info(t("status.noTasks"));
          }}
        />
      )}

      <ConfirmDialog
        open={pendingDiscard !== null}
        title={t("app.discardTitle")}
        icon={<FileX />}
        description={t("app.discardBody", { name: basename(doc?.path ?? "") || t("app.untitled") })}
        cancelLabel={t("app.keepEditing")}
        confirmLabel={t("app.discard")}
        onCancel={() => setPendingDiscard(null)}
        onConfirm={() => {
          pendingDiscard?.();
          setPendingDiscard(null);
        }}
      />

      <ConfirmDialog
        open={broadTrustAsk}
        title={t("app.broadTitle")}
        icon={<ShieldAlert />}
        description={
          <>
            <code className="rounded bg-surface-inset px-1.5 py-0.5 font-mono text-[12px] text-on-surface">
              {status?.workspace_dir ?? t("app.thisFolder")}
            </code>{" "}
            {t("app.broadBody")}
          </>
        }
        confirmLabel={t("app.trustAnyway")}
        onCancel={() => setBroadTrustAsk(false)}
        onConfirm={() => {
          setBroadTrustAsk(false);
          void handleToggleTrust(true, true);
        }}
      />

      <ConfirmDialog
        open={quitAsk}
        title={dirty ? t("app.quitDirtyTitle") : t("app.quitTitle")}
        icon={<LogOut />}
        description={
          dirty
            ? t("app.quitDirtyBody", { name: basename(doc?.path ?? "") || t("app.untitled") })
            : t("app.quitBody")
        }
        confirmLabel={dirty ? t("app.quitWithoutSaving") : t("app.quit")}
        destructive={dirty}
        onCancel={() => setQuitAsk(false)}
        onConfirm={() => void transport.quitApp()}
        extra={
          dirty && (
            <Button
              className="h-9 rounded-full px-4 text-[13px] font-medium"
              onClick={() =>
                void save().then((saved) => {
                  if (saved) return transport.quitApp();
                  setQuitAsk(false);
                })
              }
            >
              {t("app.saveAndQuit")}
            </Button>
          )
        }
      />

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onNavigate={setRoute}
        files={visibleFiles}
        onOpenFile={openFile}
        onNewNotebook={newNotebookHere}
        onSave={() => (doc ? void save() : toast.info(t("app.openNotebookFirst")))}
        onSaveAs={() => (doc ? void save(true) : toast.info(t("app.openNotebookFirst")))}
        onToggleTheme={toggleDark}
        onRunAll={() => (view === "notebook" ? void runAll() : toast.info(t("app.openNotebookFirst")))}
        onInterrupt={interrupt}
      />
    </div>
    </PreferencesProvider>
  );
}

function NotebookRow({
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
      className={`group flex items-center rounded-full text-xs font-medium transition-colors ${
        active
          ? "bg-primary-container text-on-primary-container"
          : "text-on-surface-variant hover:text-on-surface hover:bg-surface-hover"
      }`}
    >
      <Button
        variant="ghost"
        onClick={onOpen}
        className="h-auto min-w-0 flex-1 justify-start gap-2 rounded-full px-2.5 py-1.5 text-left text-xs hover:bg-transparent"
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

function SidebarBtn({
  active,
  onClick,
  icon,
  label,
  trailing,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  trailing?: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      onClick={onClick}
      className={`h-auto justify-between rounded-full px-2.5 py-1.5 text-xs ${
        active
          ? "bg-primary-container text-on-primary-container hover:bg-primary-container"
          : "text-on-surface-variant hover:text-on-surface hover:bg-surface-hover"
      }`}
    >
      <span className="flex items-center gap-2">
        {icon}
        <span>{label}</span>
      </span>
      {trailing}
    </Button>
  );
}
