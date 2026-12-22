/** The language of a cell that can run as a background task; `ts` and `js` share the Deno runtime. */
export type BackgroundLanguage = "rust" | "python" | "ts" | "js" | "go";

/** Identifies a background task: one per pinned Background cell. */
export interface BackgroundTaskRef {
  notebookPath: string;
  cellId: string;
}

export type BackgroundTaskState =
  | { state: "stopped" }
  | { state: "building" }
  | { state: "starting" }
  | { state: "running"; pid: number; ports: number[]; started_at_ms: number }
  | { state: "stopping" }
  | { state: "failed"; message: string };

export type BackgroundTaskEvent =
  | { type: "state_changed"; state: BackgroundTaskState }
  | { type: "log_batch"; lines: { stream: "stdout" | "stderr"; text: string }[] }
  /** A local bind address (127.0.0.1, localhost, 0.0.0.0, [::1]) seen in the task's output. */
  | { type: "port_detected"; port: number }
  | { type: "exited"; code: number | null };

export interface BackgroundTaskInfo extends BackgroundTaskRef {
  language: BackgroundLanguage;
  state: BackgroundTaskState;
}
