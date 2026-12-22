import type { BackgroundLanguage, BackgroundTaskEvent, BackgroundTaskInfo, BackgroundTaskRef } from "../background";
import type { CrateDependency } from "../dependencies";

/** Background tasks (pinned cells in Background mode; Shortcut cells run through `executeCell`). */
export interface BackgroundTaskTransport {
  startBackgroundTask(
    ref: BackgroundTaskRef,
    language: BackgroundLanguage,
    code: string,
    crates: CrateDependency[],
    onEvent: (event: BackgroundTaskEvent) => void,
  ): Promise<void>;
  /** Stops the task and resolves once its process group is gone. */
  stopBackgroundTask(ref: BackgroundTaskRef): Promise<void>;
  /** Stops, waits for the port to free, then starts again with `code`. */
  restartBackgroundTask(
    ref: BackgroundTaskRef,
    language: BackgroundLanguage,
    code: string,
    crates: CrateDependency[],
    onEvent: (event: BackgroundTaskEvent) => void,
  ): Promise<void>;
  listBackgroundTasks(): Promise<BackgroundTaskInfo[]>;
}
