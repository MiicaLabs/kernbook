//! Wire types of the Git sync and GitHub sign-in commands.

use serde::{Deserialize, Serialize};

/// Which credentials a Git operation used (or would use).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GitAuthSource {
    /// Git's own SSH keys or credential helper.
    Native,
    /// A token read from the `gh` CLI.
    GhCli,
    /// The token Kernbook stored after the GitHub Device Flow.
    GithubOauth,
    None,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitHubAuthState {
    pub connected: bool,
    pub source: GitAuthSource,
    pub username: Option<String>,
    /// A GitHub OAuth client id was compiled in, so the Device Flow can start.
    pub oauth_configured: bool,
    pub gh_available: bool,
    pub git_user_name: Option<String>,
    pub git_user_email: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitHubDeviceFlowChallenge {
    pub flow_id: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in_secs: u64,
    pub interval_secs: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GitHubDeviceFlowStatus {
    Pending,
    Authorized,
    Denied,
    Expired,
    Cancelled,
    Error,
}

/// Result of one `cmd_github_device_flow_poll` call. The UI calls again after `interval_secs` while `Pending`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitHubDeviceFlowPoll {
    pub status: GitHubDeviceFlowStatus,
    /// The signed-in login once `Authorized`.
    pub username: Option<String>,
    /// Redacted detail for `Error`.
    pub message: Option<String>,
    /// Seconds to wait before the next poll (grows by 5 on `slow_down`).
    pub interval_secs: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GitPullStrategy {
    #[default]
    FfOnly,
    Rebase,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitRepoStatus {
    pub is_repo: bool,
    pub branch: Option<String>,
    /// The `origin` URL with any credentials removed.
    pub remote_url: Option<String>,
    /// `owner/name` when the remote is exactly `https://github.com/...` (or the SSH form of it).
    pub github_repo: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub staged: Vec<String>,
    pub modified: Vec<String>,
    pub untracked: Vec<String>,
    pub has_conflicts: bool,
    pub conflicted_files: Vec<String>,
    pub active_auth_source: GitAuthSource,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitCommitResult {
    pub sha: String,
    pub summary: String,
    pub files_committed: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GitSyncErrorKind {
    AuthRequired,
    NonFastForward,
    NoRemote,
    Offline,
    Conflict,
    Timeout,
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitSyncError {
    pub kind: GitSyncErrorKind,
    /// Redacted: never contains a token.
    pub message: String,
    pub conflicted_files: Vec<String>,
}

/// Outcome of a pull or push. A failure is reported in `error` with `ok == false`; the command itself only
/// returns `Err` for problems outside Git (no workspace open, Git missing).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitSyncResult {
    /// `"pull"`, `"push"` or `"abort"`.
    pub operation: String,
    pub ok: bool,
    pub auth_source: GitAuthSource,
    pub error: Option<GitSyncError>,
    /// Redacted Git output.
    pub output: String,
}

/// One commit of the history, newest first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitLogEntry {
    pub sha: String,
    pub summary: String,
    pub author: String,
    /// Commit time in seconds since the Unix epoch.
    pub timestamp: i64,
}

/// A local branch.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GitBranchInfo {
    pub name: String,
    pub current: bool,
}
