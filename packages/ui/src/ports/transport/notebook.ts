import type { NotebookDocument, OpenedNotebook, RecentNotebook } from "../notebook";
import type { Locale, StarterTemplate } from "../preferences";
import type { Revision, RevisionDetail } from "../revisions";

/** Opening, saving and closing notebooks, the recent list, starter notebooks and revisions. */
export interface NotebookTransport {
  openNotebookDialog(): Promise<OpenedNotebook | null>;
  loadNotebook(path: string): Promise<OpenedNotebook>;
  saveNotebook(doc: NotebookDocument): Promise<void>;
  /** Asks for a destination and saves `doc` there (`.md` is added when missing); returns the path, or null when the user cancels. */
  saveNotebookAs(doc: NotebookDocument): Promise<string | null>;
  /** Reopens the notebook left open at the last quit, or null when there is none. */
  restoreSession(): Promise<OpenedNotebook | null>;
  /** Tells the host the notebook was closed, so it is not reopened at the next launch. */
  closeNotebook(): Promise<void>;
  /** Notebooks opened or saved lately, latest first; files gone from the disk are left out. */
  listRecentNotebooks(): Promise<RecentNotebook[]>;
  removeRecentNotebook(path: string): Promise<void>;
  /** Renames a notebook file in place (`.md` is kept when missing) and carries its cached outputs over; returns the new path. */
  renameNotebook(oldPath: string, newName: string): Promise<string>;

  /** Whether `welcome.md` already exists in the default folder (Settings → Storage). */
  starterExists(): Promise<boolean>;
  /**
   * Opens the template's notebook (`welcome.md` by default) in the default folder (Settings → Storage), or in the open
   * folder with `inWorkspace`, creating it when missing; an existing file is never overwritten. With `trust`, the
   * folder is trusted only if this call created it; a folder that already existed stays in Restricted Mode. A new
   * `welcome.md` is written in `locale` (English by default).
   */
  createStarterWorkspace(trust: boolean, template?: StarterTemplate, inWorkspace?: boolean, locale?: Locale): Promise<OpenedNotebook>;

  /** The notebook's revisions, newest first; empty for a notebook never saved. */
  listRevisions(notebookPath: string): Promise<Revision[]>;
  getRevision(notebookPath: string, revisionId: number): Promise<RevisionDetail>;
  /** Names a revision; an empty name goes back to the description of the change. */
  renameRevision(notebookPath: string, revisionId: number, title: string): Promise<void>;
  /**
   * Makes the notebook file hold that revision. The text the file had is kept as a revision first, and the
   * restore becomes a new revision that grows from the restored one. Resolves to the notebook as it now is.
   */
  restoreRevision(notebookPath: string, revisionId: number): Promise<OpenedNotebook>;
}
