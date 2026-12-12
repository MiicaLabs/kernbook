import { Channel, invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type {
  DoctorCheck,
  ExecutionEvent,
  KernbookTransport,
  KernelDescriptor,
  NotebookDocument,
  RuntimeStatusSummary,
  SecretMeta,
  SetupEvent,
  WorkspaceFile,
} from "@kernbook/ui/ports";

const loadNotebook = (path: string) => invoke<NotebookDocument>("cmd_load_notebook", { path });

export const tauriTransport: KernbookTransport = {
  discoverKernels: () => invoke<KernelDescriptor[]>("cmd_discover_kernels"),
  runDoctor: () => invoke<DoctorCheck[]>("cmd_run_doctor"),
  listWorkspaceFiles: () => invoke<WorkspaceFile[]>("cmd_list_workspace_files"),
  openNotebookDialog: async () => {
    const selected = await open({
      multiple: false,
      filters: [{ name: "Notebooks", extensions: ["md"] }],
    });
    return typeof selected === "string" ? loadNotebook(selected) : null;
  },
  loadNotebook,
  saveNotebook: (doc) => invoke("cmd_save_notebook", { doc }),
  saveNotebookAs: async (doc) => {
    const picked = await save({
      defaultPath: "untitled.md",
      filters: [{ name: "Notebooks", extensions: ["md"] }],
    });
    if (!picked) return null;
    const path = picked.endsWith(".md") ? picked : `${picked}.md`;
    await invoke("cmd_save_notebook", { doc: { ...doc, path } });
    return path;
  },
  openFolderDialog: async () => {
    const path = await open({ directory: true });
    if (typeof path !== "string") return null;
    await invoke("cmd_set_workspace_dir", { path });
    return path;
  },
  getRuntimeStatus: () => invoke<RuntimeStatusSummary>("cmd_get_runtime_status"),
  cleanCargoCache: () => invoke<number>("cmd_clean_cargo_cache"),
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
  executeCell: async (kernelName, code, onEvent) => {
    const channel = new Channel<ExecutionEvent>();
    channel.onmessage = onEvent;
    await invoke("cmd_execute_cell", { kernelName, code, onEvent: channel });
  },
  interruptKernel: () => invoke("cmd_interrupt_kernel"),
  startKernel: (name) => invoke("cmd_start_kernel", { name }),
  restartKernel: () => invoke("cmd_restart_kernel"),
  stopKernel: () => invoke("cmd_stop_kernel"),
  setWorkspaceTrust: (trusted) => invoke<boolean>("cmd_trust_workspace", { trusted }),
  autoConfigure: async (steps, onEvent) => {
    const channel = new Channel<SetupEvent>();
    channel.onmessage = onEvent;
    await invoke("cmd_auto_configure", { steps, onEvent: channel });
  },
  cancelAutoConfigure: () => invoke("cmd_cancel_auto_configure"),
};
