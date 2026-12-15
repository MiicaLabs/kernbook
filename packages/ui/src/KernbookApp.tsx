import { useCallback, useEffect, useRef, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./primitives/dropdown-menu";
import {
  ChevronDown,
  Cpu,
  FilePlus2,
  FileText,
  FileX,
  FolderOpen,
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
import { toast } from "sonner";
import { BrandMonogram } from "./components/BrandMonogram";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { CommandPalette } from "./components/CommandPalette";
import { InspectorDrawer } from "./components/InspectorDrawer";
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
  CrateDependency,
  DoctorCheck,
  KernbookTransport,
  KernelDescriptor,
  NotebookDocument,
  OpenedNotebook,
  PinMode,
  RecentWorkspace,
  RuntimeStatusSummary,
  VariableInfo,
  WorkspaceFile,
} from "./ports";
import { Badge } from "./primitives/badge";
import { Button } from "./primitives/button";
import { Kbd } from "./primitives/kbd";
import { Toaster } from "./primitives/sonner";
import { DoctorView } from "./views/DoctorView";
import { NotebookView, type NewCellKind } from "./views/NotebookView";
import { OnboardingView, type WorkspaceChoice } from "./views/OnboardingView";
import { RuntimesView } from "./views/RuntimesView";
import { SecretsView } from "./views/SecretsView";
import { SettingsView, type AppPreferences } from "./views/SettingsView";
import { WelcomeView } from "./views/WelcomeView";

export type ActiveRoute =
  | "notebook"
  | "runtimes"
  | "secrets"
  | "doctor"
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

export function KernbookApp({ transport }: { transport: KernbookTransport }) {
  return (
    <TransportProvider transport={transport}>
      <KernbookShell />
      <Toaster position="bottom-right" />
    </TransportProvider>
  );
}

function KernbookShell() {
  const transport = useTransport();
  const [route, setRoute] = useState<ActiveRoute>("welcome");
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
  const [prefs, setPrefs] = useState<AppPreferences>({
    dark: false,
    reduceMotion: false,
    fullWidth: false,
    showCounters: true,
  });
  // The shortcut handler outlives renders, so it reads the latest preferences through a ref.
  const prefsRef = useRef(prefs);
  const updatePrefs = useCallback(
    (patch: Partial<AppPreferences>) => {
      const next = { ...prefsRef.current, ...patch };
      prefsRef.current = next;
      setPrefs(next);
      transport
        .setPreferences(next)
        .catch((err) => toast.error(`Could not save preferences: ${String(err)}`));
    },
    [transport],
  );
  const savedWidths = useSavedWidths();
  const viewport = useViewportWidth();
  const themeMode = useThemeMode();
  const dark = useDark();
  const toggleDark = useCallback(() => themeStore.set(themeStore.dark() ? "light" : "dark"), []);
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
          toast.success("Kernel restarted with the current secrets");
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

  // After Auto-Configure, re-run Doctor and the kernel status (Runtimes re-discovers kernels when opened).
  const afterSetup = useCallback(() => {
    refreshChecks();
    void refreshKernels();
    void refreshStatus();
  }, [refreshChecks, refreshKernels, refreshStatus]);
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
    guard(transport.chooseDefaultFolder().then((dir) => dir && setDefaultFolder(dir)));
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

  useEffect(() => {
    transport.getPreferences().then(
      (saved) => {
        prefsRef.current = saved;
        setPrefs(saved);
        // Before the theme had a System mode, dark was a saved preference: keep it for the users who set it.
        if (saved.dark && !themeStore.chosen()) themeStore.set("dark");
      },
      () => {},
    );
  }, [transport]);

  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", prefs.reduceMotion);
  }, [prefs.reduceMotion]);

  // The pre-warm waits until the UI is up, so it never competes with the first paint.
  useEffect(() => {
    if (!booted) return;
    return schedulePostPaintPrewarm(transport, () => [
      ...new Set(docRef.current?.cells.flatMap((c) => (c.kind === "code" ? [c.language] : [])) ?? []),
    ]);
  }, [transport, booted]);

  const showOpened = ({ cached_outputs, ...opened }: OpenedNotebook) => {
    syncCrates(opened.crates).catch((err) => toast.error(String(err)));
    setDoc(opened);
    setCachedOutputs(Object.fromEntries(cached_outputs.map((c) => [c.cell_id, c])));
    setDirty(false);
    setRoute("notebook");
    void refreshFiles();
    void refreshStatus();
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
    discardable(() => void guard(transport.createStarterWorkspace(false).then(showOpened)));
  const continueOnboarding = (choice: WorkspaceChoice, trust: boolean) => {
    if (choice === "open") {
      return void guard(
        transport.openFolderDialog().then((dir) => {
          if (!dir) return;
          markOnboarded();
          setRoute("welcome");
          return Promise.all([refreshFiles(), refreshStatus()]);
        }),
      );
    }
    discardable(
      () =>
        void guard(
          transport.createStarterWorkspace(trust).then(async (opened) => {
            markOnboarded();
            showOpened(opened);
            const after = await transport.getRuntimeStatus();
            if (trust && !after.trusted) toast.info("That folder already existed, so it opened in Restricted Mode.");
          }),
        ),
    );
  };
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
      syncCrates([]).catch(() => {});
      setDoc({
        path: "",
        default_kernel: "rust",
        crates: [],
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
      void transport.closeNotebook().catch(() => {});
      syncCrates([]).catch(() => {});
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
        toast.success(`Saved ${basename(path)}`);
        // The backend moved the workspace to the file's folder; list it again.
        await Promise.all([refreshFiles(), refreshStatus()]);
        return true;
      } catch (err) {
        toast.error(`Could not save: ${String(err)}`);
        return false;
      }
    },
    [doc, transport, refreshFiles, refreshStatus],
  );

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
      () => toast.info("Interrupt signal sent to the kernel"),
      (err) => toast.error(String(err)),
    );
  }, [transport]);

  const runAll = async () => {
    if (!doc || runningAll) return;
    cancelRun.current = false;
    setRunningAll(true);
    for (const cell of doc.cells) {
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
      toast(ok ? "Workspace trusted — code execution enabled" : "Switched to Restricted Mode");
    } catch (err) {
      toast.error(String(err));
    }
  };

  const updateCells = (change: (cells: Cell[]) => Cell[]) => {
    setDoc((d) => (d ? { ...d, cells: change(d.cells) } : d));
    setDirty(true);
  };

  const handleUpdateCell = (id: string, patch: { source?: string; language?: string }) =>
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

  const handleReorder = (from: number, to: number) => updateCells((cells) => moveItem(cells, from, to));

  const handleChangePin = (id: string, pin: PinMode | null) =>
    updateCells((cells) => cells.map((c) => (c.kind === "code" && c.id === id ? { ...c, pin } : c)));

  const handleDeleteCell = (id: string) => updateCells((cells) => cells.filter((c) => c.id !== id));

  // Hands the notebook's crates to the host; a restart is needed once the kernel holds one that was removed.
  const syncCrates = (crates: CrateDependency[]) =>
    transport.syncCrates(crates).then((needsRestart) => {
      if (needsRestart) {
        toast.warning("Restart the kernel to unload removed crates: EvCxR cannot unload them live");
      }
    });

  const changeCrates = (crates: CrateDependency[], done: string) => {
    if (!doc) return;
    toast.promise(syncCrates(crates), {
      loading: "Updating crates…",
      success: () => {
        setDoc((d) => d && { ...d, crates });
        setDirty(true);
        return done;
      },
      error: (err) => String(err),
    });
  };

  const handleAddCrate = (spec: string) => {
    if (!doc) return;
    const at = spec.indexOf("@");
    const name = (at < 0 ? spec : spec.slice(0, at)).trim();
    const version = (at < 0 ? "" : spec.slice(at + 1)).trim() || "*";
    const kept = doc.crates.find((c) => c.name === name);
    if (kept?.version === version) {
      toast.info(`${name} is already added`);
      return;
    }
    changeCrates(
      [...doc.crates.filter((c) => c.name !== name), { name, version, features: kept?.features ?? [] }],
      `Added crate ${name} (${version})`,
    );
  };

  const handleRemoveCrate = (name: string) =>
    doc &&
    changeCrates(
      doc.crates.filter((c) => c.name !== name),
      `Removed crate ${name}`,
    );


  // Code cells are numbered like their editors, which skip the notes.
  let codeCount = 0;
  const outlineItems =
    doc?.cells.flatMap((c) =>
      c.kind === "code"
        ? [{ id: c.id, label: `Cell ${++codeCount} • ${c.language.toUpperCase()}` }]
        : markdownHeadings(c.source).map((h, n) => ({ ...h, id: `${c.id}:${n}` })),
    ) ?? [];

  // Without an open notebook the notebook route falls back to the welcome screen.
  const view: ActiveRoute = route === "notebook" && !doc ? "welcome" : route;
  // Configures one language, and opens Doctor where its steps and live log show; with nothing Auto-Configure
  // can run for it, Doctor still shows what is missing.
  const setUpLanguage = (id: LanguageId) => {
    // Each item keeps its own steps, shown on its own row; the cell and onboarding entry points chain by design.
    const items = languageItems(checks, id);
    if (items.length > 0) void setup.start(items);
    setRoute("doctor");
  };
  const languages = languageStatuses({
    kernels,
    checks,
    checking,
    configuring: setup.run.running ? setup.run.language : null,
  });
  // A setup that stopped or was cancelled stays visible on the onboarding screen.
  const setupNotice = (() => {
    const { running, outcome, language, logs } = setup.run;
    if (running || (outcome !== "failed" && outcome !== "cancelled")) return null;
    const name = languages.find((l) => l.id === language)?.name ?? "Setup";
    return outcome === "cancelled"
      ? { message: `${name} setup was cancelled.` }
      : { message: `${name} setup stopped on an error.`, detail: logs.at(-1)?.text };
  })();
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
  const workspaceName = basename(status?.workspace_dir ?? "") || "Workspace";
  const rustc = status?.rustc_version?.split(" ").slice(0, 2).join(" ") ?? "rustc not found";

  // Until the host has answered, a bare window: no shell and no screen that the answer could replace.
  if (!booted) {
    return (
      <div className="flex h-screen flex-col bg-surface">
        <div data-tauri-drag-region className="h-11 shrink-0 border-b border-divider bg-surface-panel" />
        <div role="status" aria-label="Loading kernbook" className="flex flex-1 items-center justify-center">
          <BrandMonogram size={32} />
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-surface text-on-surface font-sans antialiased overflow-hidden">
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
              kernbook
            </span>
          </Button>

          {!focusView && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setLeftOpen((v) => !v)}
              aria-label="Toggle workspace sidebar"
              className="size-7 rounded-[6px] text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
            >
              <PanelLeft className="w-4 h-4" />
            </Button>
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
              <span className="truncate">Search notebooks or commands...</span>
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
              aria-label="Search notebooks or commands"
              className="size-7 rounded-[6px] text-on-surface-variant hover:bg-surface-hover hover:text-on-surface lg:hidden"
            >
              <Search className="w-4 h-4" />
            </Button>
          )}
          {isNotebook && (
            <>
          <Badge
            variant="outline"
            className="hidden h-auto gap-2 border-divider bg-surface-inset px-3 py-1 tabular-nums text-on-surface xl:flex"
          >
            <span
              className={`w-2 h-2 rounded-full ${
                status?.kernel_ready ? "bg-emerald kernel-breathe" : "bg-on-surface-muted"
              }`}
            />
            <span>
              {rustc} • {status?.active_kernel ? `${status.active_kernel} ready` : "No kernel"}
            </span>
          </Badge>

          {doc && (
            <>
              <Badge
                className={`hidden h-auto px-2.5 py-1 text-[11px] xl:inline-flex ${
                  dirty || !doc.path
                    ? "bg-amber-container text-on-amber-container"
                    : "bg-emerald-container text-on-emerald-container"
                }`}
              >
                {dirty || !doc.path ? "Unsaved" : "Saved"}
              </Badge>
              <Button
                variant="outline"
                disabled={!dirty && !!doc.path}
                onClick={() => void save()}
                title={`Save (${shortcutLabel("save")})`}
                aria-label="Save"
                className="h-auto rounded-full border-divider bg-surface-inset px-3 py-1 text-xs text-on-surface hover:border-outline hover:bg-surface-inset"
              >
                <Save className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Save</span>
              </Button>
              <Button
                variant="ghost"
                onClick={() => void save(true)}
                title={`Save As… (${shortcutLabel("saveAs")})`}
                className="hidden h-auto rounded-full px-2.5 py-1 text-xs text-on-surface-variant hover:bg-surface-hover hover:text-on-surface xl:inline-flex"
              >
                Save As…
              </Button>
            </>
          )}

          <Button
            disabled={!trusted}
            aria-label={runningAll ? "Stop" : "Run all cells"}
            onClick={runningAll ? interrupt : () => void runAll()}
            className="h-auto rounded-full bg-primary px-3 py-1 text-xs text-on-primary hover:bg-primary hover:opacity-90"
          >
            {runningAll ? (
              <Square className="w-3.5 h-3.5" />
            ) : trusted ? (
              <Play className="w-3.5 h-3.5" />
            ) : (
              <Lock className="w-3.5 h-3.5" />
            )}
            <span className="hidden lg:inline">{runningAll ? "Stop" : "Run All"}</span>
          </Button>
            </>
          )}

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleDark}
            aria-label="Toggle Light and Dark mode"
            className="size-7 rounded-[6px] text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </Button>

          {isNotebook && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setRightOpen((v) => !v)}
            aria-label="Toggle right inspector"
            className="size-7 rounded-[6px] text-on-surface-variant hover:bg-surface-hover hover:text-on-surface"
          >
            <PanelRight className="w-4 h-4" />
          </Button>
          )}
        </div>
      </header>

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
                <div className="flex flex-col gap-1.5">
                  <div className="flex">
                    <Button
                      variant="outline"
                      size="sm"
                      data-testid="sidebar-new-notebook"
                      onClick={() => void newNotebookHere()}
                      aria-label={`New notebook (${shortcutLabel("newNotebook")})`}
                      title={`New notebook (${shortcutLabel("newNotebook")}) in ${workspaceName}`}
                      className={`h-8 min-w-0 flex-1 justify-start gap-1.5 rounded-[6px] border-divider px-2.5 text-[12px] text-on-surface ${folderOpen ? "rounded-r-none" : ""}`}
                    >
                      <FilePlus2 aria-hidden className="size-3.5 shrink-0" />
                      <span className="truncate">New notebook</span>
                    </Button>
                    {folderOpen && (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="outline"
                            size="sm"
                            data-testid="sidebar-new-menu"
                            aria-label="More ways to create"
                            className="h-8 w-7 rounded-[6px] rounded-l-none border-l-0 border-divider px-0 text-on-surface"
                          />
                        }
                      >
                        <ChevronDown aria-hidden className="size-3.5" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem data-testid="sidebar-menu-new-notebook" onClick={() => askTree("notebook")}>
                          New notebook in folder
                        </DropdownMenuItem>
                        <DropdownMenuItem data-testid="sidebar-menu-new-folder" onClick={() => askTree("folder")}>
                          New folder…
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem data-testid="sidebar-menu-new-scratch" onClick={() => void newNotebook()}>
                          New scratch notebook
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      data-testid="sidebar-open-folder"
                      variant="outline"
                      size="sm"
                      onClick={() => void openFolder()}
                      className="h-8 min-w-0 gap-1.5 rounded-[6px] border-divider px-2 text-[12px] text-on-surface"
                    >
                      <FolderOpen aria-hidden className="size-3.5 shrink-0" />
                      <span className="truncate">Open folder</span>
                    </Button>
                    <Button
                      data-testid="sidebar-open-notebook"
                      variant="outline"
                      size="sm"
                      onClick={() => void openDialog()}
                      title={`Open notebook (${shortcutLabel("openNotebook")})`}
                      className="h-8 min-w-0 gap-1.5 rounded-[6px] border-divider px-2 text-[12px] text-on-surface"
                    >
                      <FileText aria-hidden className="size-3.5 shrink-0" />
                      <span className="truncate">Open file</span>
                    </Button>
                  </div>
                </div>

                <nav aria-label="Workspace files" className="flex flex-col gap-1">
                  {/* A draft or a file outside the folder is not in the list: show it once, on top. */}
                  {doc && !files.some((f) => f.path === doc.path) && (
                    <NotebookRow
                      name={basename(doc.path) || "Untitled"}
                      active={view === "notebook"}
                      open
                      unsaved={dirty || !doc.path}
                      onOpen={() => setRoute("notebook")}
                      onClose={closeNotebook}
                    />
                  )}
                  {files.length === 0 && !doc && (
                    <p className="px-1 text-xs text-on-surface-muted">No notebooks in this folder.</p>
                  )}
                  {status?.workspace_dir && (
                    // Remounted when the list of notebooks changes, so the app's own saves show up too.
                    <WorkspaceTreePanel
                      key={files.map((f) => f.path).join("|")}
                      root={status.workspace_dir}
                      selectedPath={doc?.path ?? null}
                      onOpen={(path) => void openFile(path)}
                      createRequest={treeRequest}
                      onCreateRequestHandled={() => setTreeRequest(null)}
                      onPathChanged={(from, to) => {
                        // The open notebook follows its file; its cells and unsaved edits are untouched.
                        setDoc((d) =>
                          d && (d.path === from || d.path.startsWith(`${from}/`))
                            ? { ...d, path: to + d.path.slice(from.length) }
                            : d,
                        );
                        void refreshFiles();
                      }}
                    />
                  )}
                </nav>
              </div>
            )}

            <div className="mt-auto p-3 border-t border-divider flex flex-col gap-1">
              <SidebarBtn
                active={view === "runtimes"}
                onClick={() => setRoute("runtimes")}
                icon={<Cpu className="w-3.5 h-3.5" />}
                label="Runtimes"
              />
              <SidebarBtn
                active={view === "secrets"}
                onClick={() => setRoute("secrets")}
                icon={<KeyRound className="w-3.5 h-3.5" />}
                label="Secrets"
                trailing={<Kbd>{shortcutLabel("secrets")}</Kbd>}
              />
              <SidebarBtn
                active={view === "doctor"}
                onClick={() => setRoute("doctor")}
                icon={<ShieldCheck className="w-3.5 h-3.5" />}
                label="Doctor"
              />
              <SidebarBtn
                active={view === "settings"}
                onClick={() => setRoute("settings")}
                icon={<Settings className="w-3.5 h-3.5" />}
                label="Settings"
                trailing={<Kbd>{shortcutLabel("settings")}</Kbd>}
              />
            </div>
          </aside>
        )}
        {sidebarOpen && (
          <ResizeHandle
            side="left"
            label="Resize workspace sidebar"
            width={widths.left}
            min={MIN_SIDEBAR}
            max={maxWidth("left", widths, open, viewport)}
            onResize={(w) => resize("left", w)}
            onReset={() => layoutStore.reset("left")}
          />
        )}

        <main className="flex-1 bg-surface overflow-y-auto px-6 py-5">
          {/* Stays mounted behind other views so cell outputs survive navigation. */}
          {doc && (
            <div hidden={view !== "notebook"}>
              <NotebookView
                trusted={trusted}
                doc={doc}
                cachedOutputs={cachedOutputs}
                showCounters={prefs.showCounters}
                fullWidth={prefs.fullWidth}
                onUpdateCell={handleUpdateCell}
                onInsertCell={handleInsertCell}
                onDeleteCell={handleDeleteCell}
                onReorder={handleReorder}
                onChangePin={handleChangePin}
                onFocusCell={setActiveCellId}
                onRunEnd={(ok) => {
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
              prefs={prefs}
              onUpdate={updatePrefs}
              trusted={trusted}
              onToggleTrust={(next) => void handleToggleTrust(next)}
              defaultFolder={defaultFolder}
              onChooseFolder={() => void chooseDefaultFolder()}
            />
          )}
          {view === "onboarding" && (
            <OnboardingView
              statuses={languages}
              notice={setupNotice}
              onOpenDoctor={() => setRoute("doctor")}
              onCheck={recheckEnvironment}
              onSetUp={setUpLanguage}
              onContinue={continueOnboarding}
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
            label="Resize inspector"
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
            showCrates={
              doc.crates.length > 0 || doc.cells.some((c) => c.kind === "code" && c.language === "rust")
            }
            crates={doc.crates}
            onAddCrate={handleAddCrate}
            onRemoveCrate={handleRemoveCrate}
            width={widths.right}
            activeCellLanguage={activeCellLanguage}
            cacheBytes={rustCache.bytes}
            onClearCache={() => void rustCache.clear()}
            variables={variables}
            variablesLoading={variablesLoading}
            onRefreshVariables={() => void refreshVariables()}
            outlineItems={outlineItems}
          />
        )}
      </div>

      {/* 3. Slim 28px Status Bar */}
      {!emptyShell && (
        <footer className="h-7 shrink-0 bg-surface-panel border-t border-divider px-4 flex items-center justify-between text-[11px] select-none">
          <span className="font-mono text-on-surface-variant">
            {status?.active_kernel ? `Kernel: ${status.active_kernel}` : "No active kernel"}
          </span>
          {isNotebook && (
            <div className="flex items-center gap-4">
              <span className="font-mono text-on-surface-muted">UTF-8</span>
              <span className="text-on-surface-muted">Markdown (.md)</span>
            </div>
          )}
        </footer>
      )}

      <ConfirmDialog
        open={pendingDiscard !== null}
        title="Discard unsaved changes?"
        icon={<FileX />}
        description={`${basename(doc?.path ?? "") || "Untitled"} has changes that are not saved. If you continue, they are lost.`}
        cancelLabel="Keep editing"
        confirmLabel="Discard"
        onCancel={() => setPendingDiscard(null)}
        onConfirm={() => {
          pendingDiscard?.();
          setPendingDiscard(null);
        }}
      />

      <ConfirmDialog
        open={broadTrustAsk}
        title="Trust this broad folder?"
        icon={<ShieldAlert />}
        description={
          <>
            <code className="rounded bg-surface-inset px-1.5 py-0.5 font-mono text-[12px] text-on-surface">
              {status?.workspace_dir ?? "This folder"}
            </code>{" "}
            is a shared or very wide location. Every notebook and file in it could run code as you and read your
            Keychain secrets. A dedicated project folder is safer.
          </>
        }
        confirmLabel="Trust anyway"
        onCancel={() => setBroadTrustAsk(false)}
        onConfirm={() => {
          setBroadTrustAsk(false);
          void handleToggleTrust(true, true);
        }}
      />

      <ConfirmDialog
        open={quitAsk}
        title={dirty ? "Save before quitting?" : "Quit kernbook?"}
        icon={<LogOut />}
        description={
          dirty
            ? `${basename(doc?.path ?? "") || "Untitled"} has changes that are not saved. Save them, or quit and lose them.`
            : "Anything still running is stopped."
        }
        confirmLabel={dirty ? "Quit without saving" : "Quit"}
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
              Save and quit
            </Button>
          )
        }
      />

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onNavigate={setRoute}
        files={files}
        onOpenFile={openFile}
        onNewNotebook={newNotebookHere}
        onSave={() => (doc ? void save() : toast.info("Open a notebook first"))}
        onSaveAs={() => (doc ? void save(true) : toast.info("Open a notebook first"))}
        onToggleTheme={toggleDark}
        onRunAll={() => (view === "notebook" ? void runAll() : toast.info("Open a notebook first"))}
        onInterrupt={interrupt}
      />
    </div>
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
            aria-label="Unsaved changes"
            className="w-1.5 h-1.5 rounded-full bg-amber shrink-0"
          />
        )}
      </Button>
      {open && (
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onClose}
          aria-label="Close notebook"
          title="Close notebook"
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
