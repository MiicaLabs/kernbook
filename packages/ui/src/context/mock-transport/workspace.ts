import type { WorkspaceTransport } from "../../ports";
import { mock, MOCK_DOC } from "./state";

export const mockWorkspace: WorkspaceTransport = {
  listWorkspaceFiles: async () => [{ name: "http-latency.md", path: MOCK_DOC.path, kind: "md" }],
  onWorkspaceFilesChanged: () => () => {},
  openFolderDialog: async () => null,
  openWorkspaceInFinder: async () => {},
  listRecentWorkspaces: async () => mock.workspaces,
  openWorkspace: async () => {},
  removeRecentWorkspace: async (path) =>
    void (mock.workspaces = mock.workspaces.filter((w) => w.path !== path)),
  getDefaultFolder: async () => "/Users/demo/Documents/Kernbook",
  chooseDefaultFolder: async () => null,
  listWorkspaceTree: async () => [
    { kind: "file", name: "http-latency.md", path: MOCK_DOC.path, file_kind: "md" },
  ],
  createWorkspaceEntry: async (parent, name) => `${parent}/${name}`,
  renameWorkspaceEntry: async (path) => path,
  moveWorkspaceEntry: async (path) => path,
  deleteWorkspaceEntry: async () => {},
  onWorkspaceTreeChanged: () => () => {},
  setWorkspaceTrust: async (trusted) => (mock.trusted = trusted),
  listTrustedWorkspaces: async () => [],
  revokeTrustedWorkspace: async () => {},
  readWorkspaceManifest: async () => null,
  writeWorkspaceManifest: async () => ({ ok: true, diagnostics: [] }),
};
