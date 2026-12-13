import { createContext, useContext, type ReactNode } from "react";
import type {
  AppPreferences,
  KernbookTransport,
  NotebookDocument,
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

export const mockTransport: KernbookTransport = {
  discoverKernels: async () => [
    {
      name: "rust",
      display_name: "Rust",
      language: "rust",
      spec_dir: "/Users/macbook/Library/Jupyter/kernels/rust",
    },
    {
      name: "python3",
      display_name: "Python 3",
      language: "python",
      spec_dir: "/opt/homebrew/Cellar/jupyterlab/libexec/share/jupyter/kernels/python3",
    },
  ],
  runDoctor: async () => [
    {
      id: "rustc",
      title: "rustc 1.98.0",
      detail: "/Users/macbook/.rustup/toolchains/stable-aarch64-apple-darwin",
      badge: "Verified",
      severity: "ok",
    },
    {
      id: "rust-src",
      title: "rust-src component",
      detail: "Required for EvCxR & completions",
      badge: "Installed",
      severity: "ok",
    },
    {
      id: "evcxr",
      title: "evcxr_jupyter v0.23.0",
      detail: "ZeroMQ handshake 34 ms",
      badge: "Ready",
      severity: "ok",
    },
    {
      id: "xcode-clt",
      title: "Xcode Command Line Tools",
      detail: "Apple clang linker ready",
      badge: "Verified",
      severity: "ok",
    },
    {
      id: "uv-venv",
      title: "Python uv virtual environment",
      detail: "No local .venv found in rust-experiments",
      badge: "Optional Warning",
      severity: "warning",
      remediation_cmd: "uv venv",
    },
  ],
  listWorkspaceFiles: async () => [{ name: "http-latency.md", path: MOCK_DOC.path, kind: "md" }],
  onWorkspaceFilesChanged: () => () => {},
  openNotebookDialog: async () => OPENED_DOC,
  loadNotebook: async () => OPENED_DOC,
  saveNotebook: async () => {},
  saveNotebookAs: async (doc) => doc.path || "/Users/demo/notebooks/untitled.md",
  restoreSession: async () => null,
  closeNotebook: async () => {},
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
    cargo_cache_bytes: 0,
    trusted: mockTrusted,
    broad_workspace: false,
    sql_ready: mockSql,
  }),
  cleanCargoCache: async () => 0,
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
  stopKernel: async () => void (mockKernel = null),
  setWorkspaceTrust: async (trusted) => (mockTrusted = trusted),
  starterExists: async () => mockStarter,
  createStarterWorkspace: async (trust) => {
    mockTrusted = trust;
    mockStarter = true;
    return {
      ...OPENED_DOC,
      path: "/Users/demo/Documents/Kernbook/welcome.md",
      cells: [{ kind: "markdown", id: "w1", source: "# Welcome to kernbook" }],
    };
  },
  syncCrates: async () => false,
  setCloseHandler: () => {},
  quitApp: async () => {},
  autoConfigure: async (steps, onEvent) => {
    for (const step of steps) {
      onEvent({ type: "step_started", step });
      await new Promise((r) => setTimeout(r, 200));
      onEvent({ type: "output", step, stream: "stdout", text: `${step}: done (mock)` });
      onEvent({ type: "step_finished", step, ok: true });
    }
    onEvent({ type: "done", ok: true, cancelled: false });
  },
  cancelAutoConfigure: async () => {},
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
