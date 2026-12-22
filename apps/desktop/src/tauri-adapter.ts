import { Channel, invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  RuntimeMissingError,
  type AppPreferences,
  type BackgroundTaskEvent,
  type BackgroundTaskInfo,
  type CacheStats,
  type DependencyStatusEvent,
  type DependencySyncResult,
  type DoctorCheck,
  type EcosystemStatus,
  type ExecutionEvent,
  type GitBranchInfo,
  type GitCommitResult,
  type GitLogEntry,
  type GitPullStrategy,
  type GitRepoStatus,
  type GitSyncResult,
  type GitHubAuthState,
  type GitHubDeviceFlowChallenge,
  type GitHubDeviceFlowPoll,
  type KernbookTransport,
  type KernelDescriptor,
  type KernelTimingReport,
  type MissingRuntime,
  type OpenedNotebook,
  type PoolStateDto,
  type RecentNotebook,
  type RecentWorkspace,
  type Revision,
  type RevisionDetail,
  type RuntimeStatusSummary,
  type RustCacheStatus,
  type SecretMeta,
  type SetupEvent,
  type ManifestReadResult,
  type ManifestWriteResult,
  type ThemeMode,
  type TrustedWorkspaceEntry,
  type UpdateCheckResult,
  type WorkspaceManifest,
  type VariableInfo,
  type WorkspaceFile,
  type WorkspaceTreeNode,
} from "@kernbook/ui/ports";

/** The backend reports a missing Python or Rust kernel as `runtime-missing:<language>`. */
const asRunError = (err: unknown) => {
  const match = /^runtime-missing:(python|rust)$/.exec(String(err));
  return match ? new RuntimeMissingError(match[1] as MissingRuntime) : err;
};

const loadNotebook = (path: string) => invoke<OpenedNotebook>("cmd_load_notebook", { path });

let closeHandler: (() => void) | null = null;
let closeListening = false;

export const tauriTransport: KernbookTransport = {
  discoverKernels: () => invoke<KernelDescriptor[]>("cmd_discover_kernels"),
  runDoctor: () => invoke<DoctorCheck[]>("cmd_run_doctor"),
  listWorkspaceFiles: () => invoke<WorkspaceFile[]>("cmd_list_workspace_files"),
  onWorkspaceFilesChanged: (cb) => {
    const unlisten = listen("workspace-files-changed", () => cb());
    return () => void unlisten.then((off) => off());
  },
  listWorkspaceTree: () => invoke<WorkspaceTreeNode[]>("cmd_list_workspace_tree"),
  createWorkspaceEntry: (parent, name, kind, locale) =>
    invoke<string>("cmd_create_workspace_entry", { parent, name, kind, locale }),
  renameNotebook: (oldPath, newName) => invoke<string>("cmd_rename_notebook", { oldPath, newName }),
  renameWorkspaceEntry: (path, newName) => invoke<string>("cmd_rename_workspace_entry", { path, newName }),
  moveWorkspaceEntry: (path, newParent) => invoke<string>("cmd_move_workspace_entry", { path, newParent }),
  deleteWorkspaceEntry: (path) => invoke("cmd_delete_workspace_entry", { path }),
  onWorkspaceTreeChanged: (cb) => {
    const unlisten = listen("workspace-tree-changed", () => cb());
    return () => void unlisten.then((off) => off());
  },
  openExternalUrl: (url) => invoke("cmd_open_external_url", { url }),
  startBackgroundTask: async (ref, language, code, crates, onEvent) => {
    const channel = new Channel<BackgroundTaskEvent>();
    channel.onmessage = onEvent;
    await invoke("cmd_start_background_task", { ...ref, language, code, crates, onEvent: channel });
  },
  stopBackgroundTask: (ref) => invoke("cmd_stop_background_task", { ...ref }),
  restartBackgroundTask: async (ref, language, code, crates, onEvent) => {
    const channel = new Channel<BackgroundTaskEvent>();
    channel.onmessage = onEvent;
    await invoke("cmd_restart_background_task", { ...ref, language, code, crates, onEvent: channel });
  },
  listBackgroundTasks: () => invoke<BackgroundTaskInfo[]>("cmd_list_background_tasks"),
  openNotebookDialog: async () => {
    const selected = await open({
      defaultPath: await invoke<string>("cmd_get_default_folder"),
      multiple: false,
      filters: [{ name: "Notebooks", extensions: ["md"] }],
    });
    return typeof selected === "string" ? loadNotebook(selected) : null;
  },
  loadNotebook,
  saveNotebook: async (doc) => void (await invoke<string>("cmd_save_notebook", { doc })),
  saveNotebookAs: async (doc) => {
    const folder = await invoke<string>("cmd_get_default_folder", { create: true });
    const picked = await save({
      defaultPath: `${folder}/untitled.md`,
      filters: [{ name: "Notebooks", extensions: ["md"] }],
    });
    // The backend adds `.md` to a name typed without an extension and returns the path it wrote.
    return picked ? invoke<string>("cmd_save_notebook", { doc: { ...doc, path: picked } }) : null;
  },
  restoreSession: () => invoke<OpenedNotebook | null>("cmd_restore_session"),
  closeNotebook: () => invoke("cmd_forget_notebook"),
  openFolderDialog: async () => {
    const path = await open({ directory: true, defaultPath: await invoke<string>("cmd_get_default_folder") });
    if (typeof path !== "string") return null;
    await invoke("cmd_set_workspace_dir", { path });
    return path;
  },
  openWorkspaceInFinder: () => invoke("cmd_open_workspace_folder"),
  listRecentNotebooks: () => invoke<RecentNotebook[]>("cmd_list_recent_notebooks"),
  removeRecentNotebook: (path) => invoke("cmd_remove_recent_notebook", { path }),
  listRecentWorkspaces: () => invoke<RecentWorkspace[]>("cmd_list_recent_workspaces"),
  openWorkspace: (path) => invoke("cmd_open_workspace", { path }),
  removeRecentWorkspace: (path) => invoke("cmd_remove_recent_workspace", { path }),
  getOnboardingCompleted: () => invoke<boolean>("cmd_get_onboarding_completed"),
  setOnboardingCompleted: () => invoke("cmd_set_onboarding_completed"),
  getDefaultFolder: () => invoke<string>("cmd_get_default_folder"),
  chooseDefaultFolder: async () => {
    const path = await open({
      directory: true,
      defaultPath: await invoke<string>("cmd_get_default_folder", { create: true }),
    });
    if (typeof path !== "string") return null;
    const empty = await invoke<boolean>("cmd_set_default_folder", { path });
    return { path, empty };
  },
  getRuntimeStatus: () => invoke<RuntimeStatusSummary>("cmd_get_runtime_status"),
  triggerPostPaintPrewarm: (notebookLanguages) =>
    invoke("cmd_trigger_post_paint_prewarm", { notebookLanguages }),
  getPoolState: () => invoke<PoolStateDto>("cmd_get_pool_state"),
  setPrewarmPreference: (enabled) => invoke("cmd_set_prewarm_preference", { enabled }),
  getKernelTiming: () => invoke<KernelTimingReport | null>("cmd_get_kernel_timing"),
  onPoolStateChanged: (cb) => {
    const unlisten = listen<PoolStateDto>("pool-state-changed", (event) => cb(event.payload));
    return () => void unlisten.then((off) => off());
  },
  getRustCacheStatus: () => invoke<RustCacheStatus>("cmd_get_rust_cache_status"),
  clearRustCache: () => invoke<number>("cmd_clear_rust_cache"),
  setWindowTheme: (mode: ThemeMode) => invoke("cmd_set_window_theme", { mode }),
  listSecrets: () => invoke<SecretMeta[]>("cmd_list_secrets"),
  saveSecret: (scope, key, value) => invoke<SecretMeta>("cmd_save_secret", { scope, key, value }),
  revealSecret: (scope, key) => invoke<string>("cmd_reveal_secret", { scope, key }),
  deleteSecret: (scope, key) => invoke("cmd_delete_secret", { scope, key }),
  exportRedactedDoctorReport: async () => {
    const destPath = await save({
      defaultPath: "kernbook-doctor-report.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    return destPath ? invoke<string>("cmd_export_doctor_report", { destPath }) : null;
  },
  getAppVersion: () => getVersion(),
  getUserPreferences: () => invoke<string | null>("cmd_get_user_preferences"),
  setUserPreferences: (json) => invoke("cmd_set_user_preferences", { json }),
  gitStatus: () => invoke<GitRepoStatus>("cmd_git_status"),
  gitInit: () => invoke<GitRepoStatus>("cmd_git_init"),
  gitCommit: (message) => invoke<GitCommitResult>("cmd_git_commit", { message }),
  gitLog: (limit) => invoke<GitLogEntry[]>("cmd_git_log", { limit }),
  gitBranches: () => invoke<GitBranchInfo[]>("cmd_git_branches"),
  gitSwitchBranch: (name, create) => invoke<GitRepoStatus>("cmd_git_switch_branch", { name, create }),
  gitPull: (strategy: GitPullStrategy) => invoke<GitSyncResult>("cmd_git_pull", { strategy }),
  gitPush: () => invoke<GitSyncResult>("cmd_git_push"),
  gitAbortSync: () => invoke<GitSyncResult>("cmd_git_abort_sync"),
  githubAuthStatus: () => invoke<GitHubAuthState>("cmd_github_auth_status"),
  githubDeviceFlowStart: () => invoke<GitHubDeviceFlowChallenge>("cmd_github_device_flow_start"),
  githubDeviceFlowPoll: (flowId) => invoke<GitHubDeviceFlowPoll>("cmd_github_device_flow_poll", { flowId }),
  githubDeviceFlowCancel: (flowId) => invoke("cmd_github_device_flow_cancel", { flowId }),
  githubAuthDisconnect: () => invoke("cmd_github_auth_disconnect"),
  readWorkspaceManifest: () => invoke<ManifestReadResult | null>("cmd_read_workspace_manifest"),
  writeWorkspaceManifest: (manifest: WorkspaceManifest) =>
    invoke<ManifestWriteResult>("cmd_write_workspace_manifest", { manifest }),
  getCacheStats: () => invoke<CacheStats>("cmd_get_cache_stats"),
  clearOutputCache: () => invoke<number>("cmd_clear_output_cache"),
  listTrustedWorkspaces: () => invoke<TrustedWorkspaceEntry[]>("cmd_list_trusted_workspaces"),
  revokeTrustedWorkspace: (path) => invoke("cmd_revoke_trusted_workspace", { path }),
  checkForUpdates: () => invoke<UpdateCheckResult>("cmd_check_for_updates"),
  getPreferences: () => invoke<AppPreferences>("cmd_get_preferences"),
  setPreferences: (prefs) => invoke("cmd_set_preferences", { prefs }),
  executeCell: async (kernelName, code, onEvent, cell) => {
    const channel = new Channel<ExecutionEvent>();
    channel.onmessage = onEvent;
    await invoke("cmd_execute_cell", {
      kernelName,
      code,
      notebookPath: cell?.notebookPath,
      cellIndex: cell?.cellIndex,
      onEvent: channel,
    }).catch((err) => {
      throw asRunError(err);
    });
  },
  clearCellOutput: (notebookPath, cellIndex) =>
    invoke("cmd_clear_cell_output", { notebookPath, cellIndex }),
  interruptKernel: () => invoke("cmd_interrupt_kernel"),
  startKernel: (name) =>
    invoke<void>("cmd_start_kernel", { name }).catch((err) => {
      throw asRunError(err);
    }),
  restartKernel: () => invoke("cmd_restart_kernel"),
  listVariables: () => invoke<VariableInfo[]>("cmd_list_variables"),
  resetSql: () => invoke("cmd_reset_sql"),
  stopKernel: () => invoke("cmd_stop_kernel"),
  setWorkspaceTrust: (trusted, confirmBroad) =>
    invoke<boolean>("cmd_trust_workspace", { trusted, confirmBroad }),
  starterExists: () => invoke<boolean>("cmd_starter_exists"),
  createStarterWorkspace: (trust, template, inWorkspace, locale) =>
    invoke<OpenedNotebook>("cmd_create_starter_workspace", { trust, template, inWorkspace, locale }),
  syncDependencies: (notebookPath, dependencies, jsPackageManager, force = false) =>
    invoke<DependencySyncResult>("cmd_sync_dependencies", {
      notebookPath,
      dependencies,
      jsPackageManager,
      force,
    }),
  getDependencyStatus: () => invoke<EcosystemStatus[]>("cmd_get_dependency_status"),
  listRevisions: (notebookPath) => invoke<Revision[]>("cmd_list_revisions", { notebookPath }),
  getRevision: (notebookPath, revisionId) => invoke<RevisionDetail>("cmd_get_revision", { notebookPath, revisionId }),
  renameRevision: (notebookPath, revisionId, title) =>
    invoke<void>("cmd_rename_revision", { notebookPath, revisionId, title }),
  restoreRevision: (notebookPath, revisionId) =>
    invoke<OpenedNotebook>("cmd_restore_revision", { notebookPath, revisionId }),
  onDependencyStatusChanged: (cb) => {
    const unlisten = listen<DependencyStatusEvent>("dependency-status-changed", (event) => cb(event.payload));
    return () => void unlisten.then((off) => off());
  },
  setCloseHandler: (handler) => {
    closeHandler = handler;
    if (closeListening) return;
    closeListening = true;
    void getCurrentWindow().onCloseRequested((event) => {
      if (!closeHandler) return;
      event.preventDefault();
      closeHandler();
    });
  },
  quitApp: () => getCurrentWindow().destroy(),
  autoConfigure: async (steps, onEvent) => {
    const channel = new Channel<SetupEvent>();
    channel.onmessage = onEvent;
    await invoke("cmd_auto_configure", { steps, onEvent: channel });
  },
  cancelAutoConfigure: () => invoke("cmd_cancel_auto_configure"),
};
