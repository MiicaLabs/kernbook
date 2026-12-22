import type { GitRepoStatus, GitTransport } from "../../ports";

const MOCK_GIT_STATUS: GitRepoStatus = {
  is_repo: false,
  branch: null,
  remote_url: null,
  github_repo: null,
  ahead: 0,
  behind: 0,
  staged: [],
  modified: [],
  untracked: [],
  has_conflicts: false,
  conflicted_files: [],
  active_auth_source: "none",
};

export const mockGit: GitTransport = {
  gitStatus: async () => MOCK_GIT_STATUS,
  gitInit: async () => MOCK_GIT_STATUS,
  gitCommit: async () => ({ sha: "0000000", summary: "mock", files_committed: 0 }),
  gitLog: async () => [],
  gitBranches: async () => [{ name: "main", current: true }],
  gitSwitchBranch: async () => MOCK_GIT_STATUS,
  gitPull: async () => ({ operation: "pull", ok: true, auth_source: "none", error: null, output: "" }),
  gitPush: async () => ({ operation: "push", ok: true, auth_source: "none", error: null, output: "" }),
  gitAbortSync: async () => ({ operation: "abort", ok: true, auth_source: "none", error: null, output: "" }),
  githubAuthStatus: async () => ({
    connected: false,
    source: "none",
    username: null,
    oauth_configured: false,
    gh_available: false,
    git_user_name: null,
    git_user_email: null,
  }),
  githubDeviceFlowStart: async () => {
    throw new Error("oauth_not_configured");
  },
  githubDeviceFlowPoll: async () => ({ status: "cancelled", username: null, message: null, interval_secs: 5 }),
  githubDeviceFlowCancel: async () => {},
  githubAuthDisconnect: async () => {},
};
