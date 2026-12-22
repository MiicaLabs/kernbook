import type { NotebookTransport } from "../../ports";
import { mock, OPENED_DOC } from "./state";

export const mockNotebook: NotebookTransport = {
  openNotebookDialog: async () => OPENED_DOC,
  loadNotebook: async () => {
    mock.sql = false;
    mock.kernel = null;
    return OPENED_DOC;
  },
  saveNotebook: async () => {},
  saveNotebookAs: async (doc) => doc.path || "/Users/demo/notebooks/untitled.md",
  restoreSession: async () => null,
  closeNotebook: async () => {
    mock.sql = false;
    mock.kernel = null;
  },
  listRecentNotebooks: async () => mock.recents,
  removeRecentNotebook: async (path) =>
    void (mock.recents = mock.recents.filter((r) => r.path !== path)),
  renameNotebook: async (oldPath) => oldPath,
  starterExists: async () => mock.starter,
  createStarterWorkspace: async (trust, template = "welcome") => {
    mock.trusted = trust;
    mock.starter = true;
    const name = { welcome: "welcome", runbook: "runbook", blank: "untitled" }[template];
    return {
      ...OPENED_DOC,
      path: `/Users/demo/Documents/Kernbook/${name}.md`,
      cells: [{ kind: "markdown", id: "w1", source: template === "welcome" ? "# Welcome to kernbook" : `# ${name}` }],
    };
  },
  listRevisions: async () => [],
  getRevision: async () => {
    throw new Error("no such revision");
  },
  renameRevision: async () => {},
  restoreRevision: async () => {
    throw new Error("no such revision");
  },
};
