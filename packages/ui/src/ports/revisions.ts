/** What a save changed, as counts: the interface words it. */
export interface ChangeSummary {
  first: boolean;
  cellsAdded: number;
  cellsRemoved: number;
  cellsEdited: number;
  packages: boolean;
  kernel: boolean;
  other: boolean;
}

export type RevisionSource = "save" | "restore" | "git" | "external";

/** One saved state of a notebook. Revisions live in the app's database, never in the `.md` file. */
export interface Revision {
  id: number;
  notebookPath: string;
  sha: string;
  /** A name the user gave; absent means the change is described from `change`. */
  title: string | null;
  /** The `ChangeSummary` as JSON. */
  change: string;
  source: RevisionSource;
  /** The revision this one grew from: the previous save, or the one a restore went back to. */
  parentId: number | null;
  /** The Git commit that holds exactly this text. */
  gitCommitOid: string | null;
  /** Seconds since the Unix epoch. */
  createdAt: number;
  bytes: number;
}

export interface RevisionDetail {
  revision: Revision;
  /** The notebook's Markdown at that revision. */
  content: string;
}
