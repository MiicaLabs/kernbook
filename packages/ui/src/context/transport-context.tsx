import { createContext, useContext, type ReactNode } from "react";
import type {
  AppPreferences,
  GitRepoStatus,
  KernbookTransport,
  NotebookDocument,
  PoolStateDto,
  OpenedNotebook,
  RecentNotebook,
  RecentWorkspace,
  SecretMeta,
  VariableInfo,
} from "../ports";

const MOCK_DOC: NotebookDocument = {
  path: "/Users/demo/notebooks/http-latency.md",
  default_kernel: "rust",
  crates: [{ name: "serde", version: "1.0", features: ["derive"] }],
  cells: [
    { kind: "markdown", id: "m1", source: "# HTTP Latency Benchmark" },
    { kind: "code", id: "c1", language: "rust", source: "let x = 21 * 2;\nx", execution_count: null },
  ],
};

let mockUserPrefs: string | null = null;

const MOCK_GIT_STATUS: GitRepoStatus = {
  is_repo: false,
  branch: null,
  remote_url: null,
  github_repo: null,
  ahead: 0,
  behind: 0,
  staged: [],
  modified: [],
  untracked: [],
  has_conflicts: false,
  conflicted_files: [],
  active_auth_source: "none",
};

const OPENED_DOC: OpenedNotebook = { ...MOCK_DOC, cached_outputs: [] };

// Browser preview only: secrets live in memory and vanish on reload.
const mockSecrets = new Map<string, { meta: SecretMeta; value: string }>();

let mockRecents: RecentNotebook[] = [
  {
    path: MOCK_DOC.path,
    name: "http-latency.md",
    dir: "~/notebooks",
    last_opened_at: Math.floor(Date.now() / 1000) - 3600,
  },
];
let mockWorkspaces: RecentWorkspace[] = [
  {
    path: "/Users/demo/notebooks",
    name: "notebooks",
    dir: "~/notebooks",
    last_opened_at: Math.floor(Date.now() / 1000) - 3600,
    trusted: false,
  },
];
let mockOnboarded = true;
let mockKernel: string | null = null;
let mockTrusted = false;
let mockStarter = false;
let mockSql = false;
let mockPrefs: AppPreferences = {
  dark: false,
  reduceMotion: false,
  fullWidth: false,
  showCounters: true,
};

let mockPool: PoolStateDto = { rust: { state: "cold" }, attached: [], prewarm_enabled: true, timing: null };
const poolListeners = new Set<(state: PoolStateDto) => void>();
const setMockPool = (patch: Partial<PoolStateDto>) => {
  mockPool = { ...mockPool, ...patch };
  poolListeners.forEach((cb) => cb(mockPool));
};
// Empty, like a notebook that built no crates.
let mockCacheBytes = 0;

// The demo starts with neither kernel configured so Configure has something to do; finishing a language's
// steps makes its checks and its kernel ready.
const mockReady = { python: false, rustc: false, rustSrc: false, evcxr: false };
/** Puts the demo back to its start, with nothing configured, so tests do not depend on each other. */
export const resetMockSetup = () => Object.assign(mockReady, { python: false, rustc: false, rustSrc: false, evcxr: false });
let mockSetupCancelled = false;
const MOCK_LOG_DELAY_MS = 120;
/** Verified downloads of the demo run, with the size the real host would read from Content-Length. */
const MOCK_DOWNLOAD_BYTES: Record<string, number> = { "rustup-install": 19_100_000 };
const MOCK_DOWNLOAD_PARTS = 8;
const MOCK_DOWNLOAD_DELAY_MS = 250;
const MOCK_STEP_LOG: Record<string, string[]> = {
  "xcode-clt": ["Opening Apple's installer…", "Waiting for the installation to finish…", "The Command Line Tools are installed."],
  "rustup-install": [
    "Downloading https://static.rust-lang.org/rustup/archive/1.29.3/aarch64-apple-darwin/rustup-init",
    "  18.2 of 18.2 MB",
    "SHA-256 verified: 63752a19…",
    "Running rustup-init for the current user.",
    "info: installing component 'rust-src'",
  ],
  "rust-src": ["info: component 'rust-src' is up to date"],
  "evcxr-register": ["Registered the rust kernel in the app's kernels folder"],
  "python-env": ["Creating the Python environment", "Using CPython 3.13", "Installing ipykernel"],
  "python-register": ["Registered the python3 kernel in the app's kernels folder"],
};

export const mockTransport: KernbookTransport = {
  discoverKernels: async () => [
    ...(mockReady.evcxr
      ? [
          {
            name: "rust",
            display_name: "Rust",
            language: "rust",
            spec_dir: "/Users/macbook/Library/Application Support/dev.kernbook.app/kernels/rust",
          },
        ]
      : []),
    ...(mockReady.python
      ? [
          {
            name: "python3",
            display_name: "Python 3",
            language: "python",
            spec_dir: "/Users/macbook/Library/Application Support/dev.kernbook.app/kernels/python3",
          },
        ]
      : []),
  ],
  runDoctor: async () => [
    mockReady.rustc
      ? {
          id: "rustc",
          title: "rustc 1.98.0",
          detail: "/Users/demo/.rustup/toolchains/stable-aarch64-apple-darwin",
          badge: "Verified",
          severity: "ok",
          language: "rust",
        }
      : {
          id: "rustc",
          title: "rustc not found",
          detail: "Install Rust toolchain via rustup",
          badge: "Missing",
          severity: "error",
          language: "rust",
          remediation_cmd: "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh",
          fix_steps: ["rustup-install"],
        },
    mockReady.rustSrc
      ? {
          id: "rust-src",
          title: "rust-src component",
          detail: "Required for EvCxR & completions",
          badge: "Installed",
          severity: "ok",
          language: "rust",
        }
      : {
          id: "rust-src",
          title: "rust-src component",
          detail: "Required for EvCxR & completions",
          badge: "Missing",
          severity: "warning",
          language: "rust",
          requires: mockReady.rustc ? null : "rustc",
          remediation_cmd: "rustup component add rust-src",
          fix_steps: ["rust-src"],
        },
    mockReady.evcxr
      ? {
          id: "evcxr",
          title: "evcxr_jupyter",
          detail: "Rust ZeroMQ kernel registered",
          badge: "Ready",
          severity: "ok",
          language: "rust",
        }
      : {
          id: "evcxr",
          title: "evcxr_jupyter",
          detail: "Bundled with the app, no Rust kernelspec registered",
          badge: "Not Registered",
          severity: "warning",
          language: "rust",
          remediation_cmd: "evcxr_jupyter --install",
          fix_steps: ["evcxr-register"],
        },
    {
      id: "xcode-clt",
      title: "Xcode Command Line Tools",
      detail: "Apple clang linker ready",
      badge: "Verified",
      severity: "ok",
      language: "rust",
    },
    mockReady.python
      ? {
          id: "python",
          title: "Python kernel",
          detail: "Python 3 • Jupyter kernel found",
          badge: "Ready",
          severity: "ok",
          language: "python",
        }
      : {
          id: "python",
          title: "Python kernel",
          detail: "No Python kernel (ipykernel) found",
          badge: "Missing",
          severity: "error",
          language: "python",
          remediation_cmd: "python3 -m pip install --user ipykernel && python3 -m ipykernel install --user",
          fix_steps: ["python-env", "python-register"],
        },
  ],
  listWorkspaceFiles: async () => [{ name: "http-latency.md", path: MOCK_DOC.path, kind: "md" }],
  onWorkspaceFilesChanged: () => () => {},
  listWorkspaceTree: async () => [
    { kind: "file", name: "http-latency.md", path: MOCK_DOC.path, file_kind: "md" },
  ],
  createWorkspaceEntry: async (parent, name) => `${parent}/${name}`,
  renameNotebook: async (oldPath) => oldPath,
  renameWorkspaceEntry: async (path) => path,
  moveWorkspaceEntry: async (path) => path,
  deleteWorkspaceEntry: async () => {},
  onWorkspaceTreeChanged: () => () => {},
  openExternalUrl: async () => {},
  startBackgroundTask: async () => {},
  stopBackgroundTask: async () => {},
  restartBackgroundTask: async () => {},
  listBackgroundTasks: async () => [],
  openNotebookDialog: async () => OPENED_DOC,
  loadNotebook: async () => {
    mockSql = false;
    mockKernel = null;
    return OPENED_DOC;
  },
  saveNotebook: async () => {},
  saveNotebookAs: async (doc) => doc.path || "/Users/demo/notebooks/untitled.md",
  restoreSession: async () => null,
  closeNotebook: async () => {
    mockSql = false;
    mockKernel = null;
  },
  openFolderDialog: async () => null,
  openWorkspaceInFinder: async () => {},
  listRecentNotebooks: async () => mockRecents,
  removeRecentNotebook: async (path) =>
    void (mockRecents = mockRecents.filter((r) => r.path !== path)),
  listRecentWorkspaces: async () => mockWorkspaces,
  openWorkspace: async () => {},
  removeRecentWorkspace: async (path) =>
    void (mockWorkspaces = mockWorkspaces.filter((w) => w.path !== path)),
  getOnboardingCompleted: async () => mockOnboarded,
  setOnboardingCompleted: async () => void (mockOnboarded = true),
  getDefaultFolder: async () => "/Users/demo/Documents/Kernbook",
  chooseDefaultFolder: async () => null,
  getRuntimeStatus: async () => ({
    workspace_dir: "/Users/demo/notebooks",
    rustc_version: "rustc (mock)",
    active_kernel: mockKernel,
    kernel_ready: mockKernel !== null,
    trusted: mockTrusted,
    broad_workspace: false,
    sql_ready: mockSql,
  }),
  triggerPostPaintPrewarm: async () => {},
  getPoolState: async () => mockPool,
  setPrewarmPreference: async (enabled) =>
    setMockPool({
      prewarm_enabled: enabled,
      rust: enabled ? { state: "cold" } : { state: "disabled", reason: "preference" },
    }),
  getKernelTiming: async () => mockPool.timing,
  onPoolStateChanged: (cb) => {
    poolListeners.add(cb);
    return () => void poolListeners.delete(cb);
  },
  getRustCacheStatus: async () => ({ bytes: mockCacheBytes, exists: mockCacheBytes > 0 }),
  clearRustCache: async () => {
    const freed = mockCacheBytes;
    mockCacheBytes = 0;
    return freed;
  },
  setWindowTheme: async () => {},
  listSecrets: async () => [...mockSecrets.values()].map((s) => s.meta),
  saveSecret: async (scope, key, value) => {
    const meta: SecretMeta = {
      key: key.trim().toUpperCase(),
      scope,
      masked_hint: `••••••••••••${value.slice(-4)}`,
      last_used: null,
    };
    mockSecrets.set(`${scope}/${meta.key}`, { meta, value });
    return meta;
  },
  revealSecret: async (scope, key) => mockSecrets.get(`${scope}/${key}`)?.value ?? "",
  deleteSecret: async (scope, key) => void mockSecrets.delete(`${scope}/${key}`),
  exportRedactedDoctorReport: async () => null,
  getAppVersion: async () => "0.0.0-dev",
  getUserPreferences: async () => mockUserPrefs,
  setUserPreferences: async (json) => void (mockUserPrefs = json),
  gitStatus: async () => MOCK_GIT_STATUS,
  gitInit: async () => MOCK_GIT_STATUS,
  gitCommit: async () => ({ sha: "0000000", summary: "mock", files_committed: 0 }),
  gitLog: async () => [],
  gitBranches: async () => [{ name: "main", current: true }],
  gitSwitchBranch: async () => MOCK_GIT_STATUS,
  gitPull: async () => ({ operation: "pull", ok: true, auth_source: "none", error: null, output: "" }),
  gitPush: async () => ({ operation: "push", ok: true, auth_source: "none", error: null, output: "" }),
  gitAbortSync: async () => ({ operation: "abort", ok: true, auth_source: "none", error: null, output: "" }),
  githubAuthStatus: async () => ({
    connected: false,
    source: "none",
    username: null,
    oauth_configured: false,
    gh_available: false,
    git_user_name: null,
    git_user_email: null,
  }),
  githubDeviceFlowStart: async () => {
    throw new Error("oauth_not_configured");
  },
  githubDeviceFlowPoll: async () => ({ status: "cancelled", username: null, message: null, interval_secs: 5 }),
  githubDeviceFlowCancel: async () => {},
  githubAuthDisconnect: async () => {},
  readWorkspaceManifest: async () => null,
  writeWorkspaceManifest: async () => ({ ok: true, diagnostics: [] }),
  getCacheStats: async () => ({ output_cache_path: "", output_cache_bytes: 0, runtime_caches: [] }),
  clearOutputCache: async () => 0,
  listTrustedWorkspaces: async () => [],
  revokeTrustedWorkspace: async () => {},
  checkForUpdates: async () => ({
    status: "unavailable",
    current_version: "0.0.0-dev",
    latest_version: null,
    release_url: null,
    published_at: null,
  }),
  getPreferences: async () => mockPrefs,
  setPreferences: async (prefs) => void (mockPrefs = prefs),
  executeCell: async (kernelName, _code, onEvent) => {
    onEvent({ type: "status", status: "busy" });
    await new Promise((r) => setTimeout(r, 250));
    if (kernelName === "sql") {
      mockSql = true;
      onEvent({
        type: "table",
        columns: ["region", "orders", "revenue"],
        rows: [
          ["EMEA", "1204", "98213.50"],
          ["AMER", "2310", "180442.10"],
          ["APAC", "NULL", "75120.00"],
        ],
        total_rows: 3,
        truncated: false,
      });
      onEvent({ type: "status", status: "idle" });
      onEvent({ type: "completed", duration_ms: 12 });
      return;
    }
    onEvent({
      type: "stream",
      stream: "stdout",
      text: "sampled 5 edge requests\n",
    });
    onEvent({
      type: "execute_result",
      execution_count: 1,
      data: { "text/plain": "p50=13.5ms  avg=14.20ms" },
    });
    onEvent({ type: "status", status: "idle" });
    onEvent({ type: "completed", duration_ms: 142 });
  },
  clearCellOutput: async () => {},
  interruptKernel: async () => {},
  startKernel: async (name) => void (mockKernel = name),
  restartKernel: async () => {},
  listVariables: async () => {
    const found: VariableInfo[] = [];
    if (mockSql) {
      found.push({
        name: "orders",
        var_type: "table",
        value_preview: "3 cols · 3 rows",
        source: "duckdb",
      });
    }
    if (mockKernel) {
      found.push({
        name: "x",
        var_type: mockKernel === "rust" ? "i32" : "int",
        value_preview: mockKernel === "rust" ? "" : "42",
        source: mockKernel === "rust" ? "rust" : "python",
      });
    }
    return found;
  },
  resetSql: async () => void (mockSql = false),
  stopKernel: async () => {
    mockKernel = null;
    mockSql = false;
  },
  setWorkspaceTrust: async (trusted) => (mockTrusted = trusted),
  starterExists: async () => mockStarter,
  createStarterWorkspace: async (trust, template = "welcome") => {
    mockTrusted = trust;
    mockStarter = true;
    const name = { welcome: "welcome", runbook: "runbook", blank: "untitled" }[template];
    return {
      ...OPENED_DOC,
      path: `/Users/demo/Documents/Kernbook/${name}.md`,
      cells: [{ kind: "markdown", id: "w1", source: template === "welcome" ? "# Welcome to kernbook" : `# ${name}` }],
    };
  },
  syncDependencies: async () => ({ restartRequired: false, statuses: [] }),
  getDependencyStatus: async () => [],
  listRevisions: async () => [],
  getRevision: async () => {
    throw new Error("no such revision");
  },
  renameRevision: async () => {},
  restoreRevision: async () => {
    throw new Error("no such revision");
  },
  onDependencyStatusChanged: () => () => {},
  setCloseHandler: () => {},
  quitApp: async () => {},
  autoConfigure: async (steps, onEvent) => {
    mockSetupCancelled = false;
    const cancelNow = (step: string) => {
      if (!mockSetupCancelled) return false;
      onEvent({ type: "step_finished", step, ok: false });
      onEvent({ type: "done", ok: false, cancelled: true });
      return true;
    };
    for (const step of steps) {
      onEvent({ type: "step_started", step });
      const total = MOCK_DOWNLOAD_BYTES[step];
      for (let part = 1; total && part <= MOCK_DOWNLOAD_PARTS; part++) {
        await new Promise((r) => setTimeout(r, MOCK_DOWNLOAD_DELAY_MS));
        if (cancelNow(step)) return;
        const received = Math.round((total * part) / MOCK_DOWNLOAD_PARTS);
        onEvent({ type: "progress", step, current_bytes: received, total_bytes: total });
      }
      for (const text of MOCK_STEP_LOG[step] ?? [`${step}: done`]) {
        await new Promise((r) => setTimeout(r, MOCK_LOG_DELAY_MS));
        if (cancelNow(step)) return;
        onEvent({ type: "output", step, stream: "stdout", text });
      }
      if (step === "python-register") mockReady.python = true;
      if (step === "rustup-install") mockReady.rustc = mockReady.rustSrc = true;
      if (step === "rust-src") mockReady.rustSrc = true;
      if (step === "evcxr-register") mockReady.evcxr = true;
      onEvent({ type: "step_finished", step, ok: true });
    }
    onEvent({ type: "done", ok: true, cancelled: false });
  },
  cancelAutoConfigure: async () => {
    mockSetupCancelled = true;
  },
};

const TransportContext = createContext<KernbookTransport>(mockTransport);

export function TransportProvider({
  transport,
  children,
}: {
  transport: KernbookTransport;
  children: ReactNode;
}) {
  return (
    <TransportContext.Provider value={transport}>
      {children}
    </TransportContext.Provider>
  );
}

export function useTransport(): KernbookTransport {
  return useContext(TransportContext);
}
