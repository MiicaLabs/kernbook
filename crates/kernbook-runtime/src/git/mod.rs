//! Git and GitHub sync for the open workspace.

pub mod askpass;
pub mod auth;
pub mod device_flow;
pub mod sync;
pub mod types;

pub use auth::{StoredToken, TokenStore, github_repo, github_token_allowed, redact};
pub use device_flow::{DeviceFlowConfig, DeviceFlowRegistry};
pub use sync::{
    abort_sync, branches, commit, git_sync_doctor_check, git_sync_doctor_check_with,
    github_auth_state, history, init, pull, push, status, switch_branch,
};
