import type {
  Dependency,
  DependencyStatusEvent,
  DependencySyncResult,
  EcosystemStatus,
  JsPackageManager,
} from "../dependencies";

/** The notebook's packages, in every ecosystem. */
export interface DependencyTransport {
  /**
   * Makes `dependencies` the notebook's packages. Rust crates load into the running Rust kernel (rejects with its
   * error); Python, JavaScript/TypeScript and Go packages install in the background with the chosen manager, only
   * in a trusted workspace. `force` reinstalls an unchanged manifest (Retry). Progress comes through
   * `onDependencyStatusChanged`.
   */
  syncDependencies(
    notebookPath: string,
    dependencies: Dependency[],
    jsPackageManager: JsPackageManager,
    force?: boolean,
  ): Promise<DependencySyncResult>;
  getDependencyStatus(): Promise<EcosystemStatus[]>;
  /** Calls `cb` when an ecosystem's install state changes. Returns the unsubscribe function. */
  onDependencyStatusChanged(cb: (event: DependencyStatusEvent) => void): () => void;
}
