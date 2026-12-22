export interface CrateDependency {
  name: string;
  version: string;
  features: string[];
}

/** The languages a notebook dependency can belong to; `js` and `ts` share the JavaScript packages. */
export type DependencyLanguage = "rust" | "python" | "js" | "ts" | "go";

/** One notebook dependency: a Rust crate, a Python or JavaScript package, or a Go module. */
export interface Dependency {
  language: DependencyLanguage;
  name: string;
  version: string;
  /** Rust only. */
  features?: string[];
  /** Rust only; absent means the crate's default features are on. */
  defaultFeatures?: boolean;
  /** Python only: `requests[socks]`. */
  extras?: string[];
  /** JavaScript only: a custom registry URL. */
  registry?: string | null;
  /** Go only: the module path, which may stand in for `name`. */
  module?: string | null;
}

/** The package manager that installs JavaScript and TypeScript packages. */
export type JsPackageManager = "pnpm" | "npm" | "bun" | "deno";

/** The package worlds the host installs for a notebook. */
export type PackageEcosystem = "python" | "js" | "go" | "rust";

export type InstallState = "idle" | "installing" | "ready" | "error";

/** How one ecosystem's packages stand: idle, installing, ready or failed (with the installer's log). */
export interface EcosystemStatus {
  ecosystem: PackageEcosystem;
  state: InstallState;
  message?: string | null;
  log: string[];
}

export interface DependencySyncResult {
  /** The Rust kernel still holds crates that were removed, so it must restart. */
  restartRequired: boolean;
  statuses: EcosystemStatus[];
}

export interface DependencyStatusEvent {
  notebookPath: string;
  statuses: EcosystemStatus[];
}
