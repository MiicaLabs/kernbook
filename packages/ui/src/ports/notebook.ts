import type { CrateDependency, Dependency } from "./dependencies";
import type { ExecutionEvent } from "./execution";

export type Cell =
  | { kind: "markdown"; id: string; source: string }
  | {
      kind: "code";
      id: string;
      language: string;
      source: string;
      execution_count: number | null;
      /** Pinned cell: "shortcut" runs on the notebook kernel, "background" in an isolated process. Absent/null: not pinned. */
      pin?: PinMode | null;
      /** Locked against edits (the `readonly` fence attribute); it still runs. Absent: editable. */
      readonly?: boolean;
    };

export type PinMode = "shortcut" | "background";

export interface NotebookDocument {
  path: string;
  default_kernel: string;
  /** The Rust entries of `dependencies`, kept for background tasks and older documents. */
  crates: CrateDependency[];
  /** Every dependency of the notebook; absent in documents saved before polyglot packages. */
  dependencies?: Dependency[];
  cells: Cell[];
}

/** A cell run restored from the host's cache when a notebook opens. */
export interface CachedCellOutput {
  cell_id: string;
  /** The cell's code changed since this run. */
  stale: boolean;
  execution_count: number | null;
  duration_ms: number;
  status: "ok" | "error";
  events: ExecutionEvent[];
}

/** What opening a notebook returns: the document, plus the cell runs cached for it. */
export interface OpenedNotebook extends NotebookDocument {
  cached_outputs: CachedCellOutput[];
}

/** A notebook in the recent list. */
export interface RecentNotebook {
  path: string;
  name: string;
  /** The notebook's folder, with the home directory shown as `~`. */
  dir: string;
  /** Unix time in seconds. */
  last_opened_at: number;
}
