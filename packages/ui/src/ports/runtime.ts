/** A language whose kernel is missing from the machine and that kernbook can set up. */
export type MissingRuntime = "python" | "rust";

/** What `executeCell` and `startKernel` reject with when no kernel of that language is installed. */
export class RuntimeMissingError extends Error {
  language: MissingRuntime;
  constructor(language: MissingRuntime) {
    super(`${language} is not set up`);
    this.language = language;
  }
}

export interface KernelDescriptor {
  name: string;
  display_name: string;
  language: string;
  spec_dir: string;
}

export interface RuntimeStatusSummary {
  workspace_dir: string;
  rustc_version: string | null;
  active_kernel: string | null;
  kernel_ready: boolean;
  /** Whether the current workspace folder is trusted; false while no folder is open. */
  trusted: boolean;
  /** The folder is `$HOME` or a shared location (Downloads, /tmp...): trusting it needs a second confirmation. */
  broad_workspace: boolean;
  /** Whether the embedded SQL engine holds a connection (it opens on the first SQL cell). */
  sql_ready: boolean;
}

/** The pre-warmed Rust kernel slot of the host's kernel pool. */
export type WarmSlotState =
  | { state: "cold" }
  | { state: "warming" }
  /** `warmed_at_ms` is unix milliseconds. */
  | { state: "warm"; warmed_at_ms: number }
  | { state: "disabled"; reason: "preference" | "untrusted" | "rust_missing" };

/** Timings of the Rust kernel's start; every field is null until it has been measured. */
export interface KernelTimingReport {
  spawn_to_ready_ms: number | null;
  warmup_cell_ms: number | null;
  first_user_cell_ms: number | null;
  first_user_from_warm_slot: boolean | null;
}

export interface PoolStateDto {
  rust: WarmSlotState;
  attached: { language: string; notebook_id: string }[];
  prewarm_enabled: boolean;
  timing: KernelTimingReport | null;
}

/** The shared EvCxR cache on disk; `bytes` is 0 when it does not exist. */
export interface RustCacheStatus {
  bytes: number;
  exists: boolean;
}
