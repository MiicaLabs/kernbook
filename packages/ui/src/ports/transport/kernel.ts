import type { CellRef, ExecutionEvent, VariableInfo } from "../execution";
import type {
  KernelDescriptor,
  KernelTimingReport,
  PoolStateDto,
  RuntimeStatusSummary,
  RustCacheStatus,
} from "../runtime";

/** Kernels: discovery, the warm pool, the EvCxR cache, cell execution, variables and the SQL engine. */
export interface KernelTransport {
  discoverKernels(): Promise<KernelDescriptor[]>;
  getRuntimeStatus(): Promise<RuntimeStatusSummary>;

  // Kernel pool (a Rust kernel started ahead of the first run) and the shared EvCxR cache
  /** Asks the host to warm the kernels the open notebook needs; an empty list means no notebook is open. */
  triggerPostPaintPrewarm(notebookLanguages: string[]): Promise<void>;
  getPoolState(): Promise<PoolStateDto>;
  setPrewarmPreference(enabled: boolean): Promise<void>;
  getKernelTiming(): Promise<KernelTimingReport | null>;
  /** Calls `cb` on every pool state change. Returns the function that unsubscribes. */
  onPoolStateChanged(cb: (state: PoolStateDto) => void): () => void;
  getRustCacheStatus(): Promise<RustCacheStatus>;
  /** Returns the bytes freed; rejects while a Rust kernel is running a cell or warming. */
  clearRustCache(): Promise<number>;

  // Execution
  /** With `cell`, the host also caches the finished run so the notebook shows it again when reopened. */
  executeCell(
    kernelName: string,
    code: string,
    onEvent: (event: ExecutionEvent) => void,
    cell?: CellRef,
  ): Promise<void>;
  /** Forgets the cached run of a cell. */
  clearCellOutput(notebookPath: string, cellIndex: number): Promise<void>;
  interruptKernel(): Promise<void>;
  startKernel(name: string): Promise<void>;
  restartKernel(): Promise<void>;
  /**
   * The SQL tables and views, then the variables of the running kernel. A kernel that is busy or starting is left out;
   * rejects in Restricted Mode.
   */
  listVariables(): Promise<VariableInfo[]>;
  /** Drops the embedded SQL engine's connection and every table in it. */
  resetSql(): Promise<void>;
  /** Stops the running kernel and drops the SQL engine's tables. */
  stopKernel(): Promise<void>;
}
