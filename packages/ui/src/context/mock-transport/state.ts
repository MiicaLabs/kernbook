import type {
  AppPreferences,
  NotebookDocument,
  OpenedNotebook,
  PoolStateDto,
  RecentNotebook,
  RecentWorkspace,
  SecretMeta,
} from "../../ports";

// The browser preview's in-memory host. Everything here vanishes on reload.

export const MOCK_DOC: NotebookDocument = {
  path: "/Users/demo/notebooks/http-latency.md",
  default_kernel: "rust",
  crates: [{ name: "serde", version: "1.0", features: ["derive"] }],
  cells: [
    { kind: "markdown", id: "m1", source: "# HTTP Latency Benchmark" },
    { kind: "code", id: "c1", language: "rust", source: "let x = 21 * 2;\nx", execution_count: null },
  ],
};

export const OPENED_DOC: OpenedNotebook = { ...MOCK_DOC, cached_outputs: [] };

/** The mutable state the mock domains share (a notebook load resets the kernel, the starter sets trust...). */
export const mock: {
  userPrefs: string | null;
  recents: RecentNotebook[];
  workspaces: RecentWorkspace[];
  onboarded: boolean;
  kernel: string | null;
  trusted: boolean;
  starter: boolean;
  sql: boolean;
  prefs: AppPreferences;
  pool: PoolStateDto;
  /** Empty, like a notebook that built no crates. */
  cacheBytes: number;
  setupCancelled: boolean;
} = {
  userPrefs: null,
  recents: [
    {
      path: MOCK_DOC.path,
      name: "http-latency.md",
      dir: "~/notebooks",
      last_opened_at: Math.floor(Date.now() / 1000) - 3600,
    },
  ],
  workspaces: [
    {
      path: "/Users/demo/notebooks",
      name: "notebooks",
      dir: "~/notebooks",
      last_opened_at: Math.floor(Date.now() / 1000) - 3600,
      trusted: false,
    },
  ],
  onboarded: true,
  kernel: null,
  trusted: false,
  starter: false,
  sql: false,
  prefs: {
    dark: false,
    reduceMotion: false,
    fullWidth: false,
    showCounters: true,
  },
  pool: { rust: { state: "cold" }, attached: [], prewarm_enabled: true, timing: null },
  cacheBytes: 0,
  setupCancelled: false,
};

// Browser preview only: secrets live in memory and vanish on reload.
export const mockSecrets = new Map<string, { meta: SecretMeta; value: string }>();

export const poolListeners = new Set<(state: PoolStateDto) => void>();
export const setMockPool = (patch: Partial<PoolStateDto>) => {
  mock.pool = { ...mock.pool, ...patch };
  poolListeners.forEach((cb) => cb(mock.pool));
};

// The demo starts with neither kernel configured so Configure has something to do; finishing a language's
// steps makes its checks and its kernel ready.
export const mockReady = { python: false, rustc: false, rustSrc: false, evcxr: false };
/** Puts the demo back to its start, with nothing configured, so tests do not depend on each other. */
export const resetMockSetup = () => Object.assign(mockReady, { python: false, rustc: false, rustSrc: false, evcxr: false });
