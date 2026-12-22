import type { AppTransport } from "./app";
import type { BackgroundTaskTransport } from "./background";
import type { DependencyTransport } from "./dependencies";
import type { GitTransport } from "./git";
import type { KernelTransport } from "./kernel";
import type { NotebookTransport } from "./notebook";
import type { SecretsTransport } from "./secrets";
import type { SetupTransport } from "./setup";
import type { WorkspaceTransport } from "./workspace";

export type {
  AppTransport,
  BackgroundTaskTransport,
  DependencyTransport,
  GitTransport,
  KernelTransport,
  NotebookTransport,
  SecretsTransport,
  SetupTransport,
  WorkspaceTransport,
};

/**
 * Injected by the host app (Tauri desktop, Web preview, or Storybook).
 * Keeps @kernbook/ui completely free of @tauri-apps/api.
 */
export interface KernbookTransport
  extends AppTransport,
    BackgroundTaskTransport,
    DependencyTransport,
    GitTransport,
    KernelTransport,
    NotebookTransport,
    SecretsTransport,
    SetupTransport,
    WorkspaceTransport {}
