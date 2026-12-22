export type GitAuthSource = "native" | "gh_cli" | "github_oauth" | "none";

export interface GitHubAuthState {
  connected: boolean;
  source: GitAuthSource;
  username: string | null;
  /** A GitHub OAuth client id is compiled in, so the Device Flow can start. */
  oauth_configured: boolean;
  gh_available: boolean;
  git_user_name: string | null;
  git_user_email: string | null;
}

export interface GitHubDeviceFlowChallenge {
  flow_id: string;
  user_code: string;
  verification_uri: string;
  expires_in_secs: number;
  interval_secs: number;
}

export type GitHubDeviceFlowStatus = "pending" | "authorized" | "denied" | "expired" | "cancelled" | "error";

/** One poll of a Device Flow; call again after `interval_secs` while `pending`. */
export interface GitHubDeviceFlowPoll {
  status: GitHubDeviceFlowStatus;
  username: string | null;
  message: string | null;
  interval_secs: number;
}

export type GitPullStrategy = "ff_only" | "rebase";

export interface GitRepoStatus {
  is_repo: boolean;
  branch: string | null;
  remote_url: string | null;
  /** `owner/name` when the remote is on github.com. */
  github_repo: string | null;
  ahead: number;
  behind: number;
  staged: string[];
  modified: string[];
  untracked: string[];
  has_conflicts: boolean;
  conflicted_files: string[];
  active_auth_source: GitAuthSource;
}

/** One commit of the history, newest first. */
export interface GitLogEntry {
  sha: string;
  summary: string;
  author: string;
  /** Seconds since the Unix epoch. */
  timestamp: number;
}

export interface GitBranchInfo {
  name: string;
  current: boolean;
}

export interface GitCommitResult {
  sha: string;
  summary: string;
  files_committed: number;
}

export type GitSyncErrorKind =
  | "auth_required"
  | "non_fast_forward"
  | "no_remote"
  | "offline"
  | "conflict"
  | "timeout"
  | "other";

export interface GitSyncResult {
  operation: "pull" | "push" | "abort";
  ok: boolean;
  auth_source: GitAuthSource;
  error: { kind: GitSyncErrorKind; message: string; conflicted_files: string[] } | null;
  output: string;
}
