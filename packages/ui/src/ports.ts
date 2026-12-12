export type ExecutionEvent =
  | { type: "status"; status: "starting" | "busy" | "idle" }
  | { type: "stream"; stream: "stdout" | "stderr"; text: string }
  | { type: "execute_result"; execution_count: number; data: Record<string, unknown> }
  | { type: "display_data"; data: Record<string, unknown> }
  | { type: "table"; columns: string[]; rows: string[][]; total_rows: number; truncated: boolean }
  | { type: "error"; ename: string; evalue: string; traceback: string[] }
  | { type: "completed"; duration_ms: number };

export interface KernelDescriptor {
  name: string;
  display_name: string;
  language: string;
  spec_dir: string;
}

export interface DoctorCheck {
  id: string;
  title: string;
  detail: string;
  badge: string;
  severity: "ok" | "warning" | "error";
  remediation_cmd?: string | null;
  /** Auto-Configure step ids that repair this check, in run order. */
  fix_steps?: string[];
}

export type SetupEvent =
  | { type: "step_started"; step: string }
  | { type: "output"; step: string; stream: "stdout" | "stderr"; text: string }
  | { type: "step_finished"; step: string; ok: boolean }
  /** Last event of a run; `ok` is false when a step failed or the run was cancelled. */
  | { type: "done"; ok: boolean; cancelled: boolean };

export type Cell =
  | { kind: "markdown"; id: string; source: string }
  | { kind: "code"; id: string; language: string; source: string; execution_count: number | null };

export interface CrateDependency {
  name: string;
  version: string;
  features: string[];
}

export interface NotebookDocument {
  path: string;
  default_kernel: string;
  crates: CrateDependency[];
  cells: Cell[];
}

export interface WorkspaceFile {
  name: string;
  path: string;
  kind: "md" | "ipynb";
}

export interface RuntimeStatusSummary {
  workspace_dir: string;
  rustc_version: string | null;
  active_kernel: string | null;
  kernel_ready: boolean;
  cargo_cache_bytes: number;
  /** Whether the current workspace folder is trusted; false while no folder is open. */
  trusted: boolean;
  /** Whether the embedded SQL engine holds a connection (it opens on the first SQL cell). */
  sql_ready: boolean;
}

export type SecretScope = "Workspace" | "Global";

export interface SecretMeta {
  key: string;
  scope: SecretScope;
  masked_hint: string;
  last_used: string;
}

/** Preferences the host saves and restores between launches. */
export interface AppPreferences {
  dark: boolean;
  reduceMotion: boolean;
  fullWidth: boolean;
  showCounters: boolean;
}

/**
 * Injected by the host app (Tauri desktop, Web preview, or Storybook).
 * Keeps @kernbook/ui completely free of @tauri-apps/api.
 */
export interface KernbookTransport {
  discoverKernels(): Promise<KernelDescriptor[]>;
  runDoctor(): Promise<DoctorCheck[]>;

  // Files & runtime status
  listWorkspaceFiles(): Promise<WorkspaceFile[]>;
  openNotebookDialog(): Promise<NotebookDocument | null>;
  loadNotebook(path: string): Promise<NotebookDocument>;
  saveNotebook(doc: NotebookDocument): Promise<void>;
  /** Asks for a destination and saves `doc` there (`.md` is added when missing); returns the path, or null when the user cancels. */
  saveNotebookAs(doc: NotebookDocument): Promise<string | null>;
  /** Reopens the notebook left open at the last quit, or null when there is none. */
  restoreSession(): Promise<NotebookDocument | null>;
  /** Tells the host the notebook was closed, so it is not reopened at the next launch. */
  closeNotebook(): Promise<void>;
  /** Lets the user pick the folder listed in the sidebar; returns it, or null when cancelled. */
  openFolderDialog(): Promise<string | null>;
  getRuntimeStatus(): Promise<RuntimeStatusSummary>;
  /** Returns the bytes freed. */
  cleanCargoCache(): Promise<number>;

  // Secrets (values live in the OS keychain, never in the notebook or the database)
  listSecrets(): Promise<SecretMeta[]>;
  saveSecret(scope: SecretScope, key: string, value: string): Promise<SecretMeta>;
  revealSecret(scope: SecretScope, key: string): Promise<string>;
  deleteSecret(scope: SecretScope, key: string): Promise<void>;

  /** Returns the written path, or null when the user cancels the save dialog. */
  exportRedactedDoctorReport(): Promise<string | null>;

  getPreferences(): Promise<AppPreferences>;
  setPreferences(prefs: AppPreferences): Promise<void>;

  // Execution
  executeCell(
    kernelName: string,
    code: string,
    onEvent: (event: ExecutionEvent) => void,
  ): Promise<void>;
  interruptKernel(): Promise<void>;
  startKernel(name: string): Promise<void>;
  restartKernel(): Promise<void>;
  /** Drops the embedded SQL engine's connection and every table in it. */
  resetSql(): Promise<void>;
  stopKernel(): Promise<void>;
  /** Trusts or distrusts the current workspace folder for good; rejects when no folder is open. */
  setWorkspaceTrust(trusted: boolean): Promise<boolean>;
  /**
   * Makes `crates` the notebook's crates and loads the new ones into the running Rust kernel;
   * rejects with the kernel's error. Resolves to true when the kernel still holds removed crates and must restart.
   */
  syncCrates(crates: CrateDependency[]): Promise<boolean>;

  /** While set, closing the window calls `handler` instead of closing; call `quitApp` to close for real. */
  setCloseHandler(handler: (() => void) | null): void;
  quitApp(): Promise<void>;

  // Auto-Configure: runs the whitelisted setup steps (`rust-src`, `evcxr-install`, `evcxr-register`, `xcode-clt`)
  autoConfigure(steps: string[], onEvent: (event: SetupEvent) => void): Promise<void>;
  cancelAutoConfigure(): Promise<void>;
}
