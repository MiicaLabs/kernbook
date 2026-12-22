import type {
  GitBranchInfo,
  GitCommitResult,
  GitHubAuthState,
  GitHubDeviceFlowChallenge,
  GitHubDeviceFlowPoll,
  GitLogEntry,
  GitPullStrategy,
  GitRepoStatus,
  GitSyncResult,
} from "../git";

/** Git and GitHub sync of the workspace folder. */
export interface GitTransport {
  gitStatus(): Promise<GitRepoStatus>;
  gitInit(): Promise<GitRepoStatus>;
  gitCommit(message: string): Promise<GitCommitResult>;
  gitLog(limit: number): Promise<GitLogEntry[]>;
  gitBranches(): Promise<GitBranchInfo[]>;
  /** Switches to a local branch, or creates it from HEAD when `create`. */
  gitSwitchBranch(name: string, create: boolean): Promise<GitRepoStatus>;
  gitPull(strategy: GitPullStrategy): Promise<GitSyncResult>;
  gitPush(): Promise<GitSyncResult>;
  gitAbortSync(): Promise<GitSyncResult>;
  githubAuthStatus(): Promise<GitHubAuthState>;
  githubDeviceFlowStart(): Promise<GitHubDeviceFlowChallenge>;
  githubDeviceFlowPoll(flowId: string): Promise<GitHubDeviceFlowPoll>;
  githubDeviceFlowCancel(flowId: string): Promise<void>;
  githubAuthDisconnect(): Promise<void>;
}
