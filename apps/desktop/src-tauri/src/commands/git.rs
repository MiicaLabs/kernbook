//! Tauri commands for Git sync and GitHub sign-in. Every command works on the open workspace folder held
//! by `AppState`, never on a path sent by the UI.

use std::path::PathBuf;

use kernbook_runtime::git::{
    self, DeviceFlowConfig, DeviceFlowRegistry, StoredToken, TokenStore,
    types::{
        GitBranchInfo, GitCommitResult, GitHubAuthState, GitHubDeviceFlowChallenge,
        GitHubDeviceFlowPoll, GitLogEntry, GitPullStrategy, GitRepoStatus, GitSyncResult,
    },
};
use kernbook_storage::github_token;
use tauri::State;
use zeroize::Zeroizing;

use super::AppState;

/// The OAuth token in the OS secure store (Keychain, Secret Service).
#[derive(Clone, Copy)]
pub struct KeychainTokenStore;

impl TokenStore for KeychainTokenStore {
    fn load(&self) -> Result<Option<StoredToken>, String> {
        Ok(github_token::load()?.map(|t| StoredToken {
            login: t.login,
            token: Zeroizing::new(t.token.to_string()),
        }))
    }

    fn save(&self, login: &str, token: &str) -> Result<(), String> {
        github_token::save(login, token)
    }

    fn delete(&self) -> Result<(), String> {
        github_token::delete()
    }
}

fn workspace(state: &AppState) -> Result<PathBuf, String> {
    state
        .workspace()
        .ok_or_else(|| "no workspace open".to_owned())
}

/// The open folder, for the operations that can run what the repository carries (hooks, SSH commands):
/// only a trusted folder may do that.
fn trusted_workspace(state: &AppState) -> Result<PathBuf, String> {
    if !state.trusted.load(std::sync::atomic::Ordering::SeqCst) {
        return Err("Trust this workspace to use Git sync: its repository can run programs".into());
    }
    workspace(state)
}

/// Runs blocking Git or HTTP work off the async runtime.
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn cmd_git_status(state: State<'_, AppState>) -> Result<GitRepoStatus, String> {
    let ws = workspace(&state)?;
    blocking(move || git::status(&ws)).await
}

#[tauri::command]
pub async fn cmd_git_init(state: State<'_, AppState>) -> Result<GitRepoStatus, String> {
    let ws = trusted_workspace(&state)?;
    blocking(move || git::init(&ws)).await
}

#[tauri::command]
pub async fn cmd_git_commit(
    state: State<'_, AppState>,
    message: String,
) -> Result<GitCommitResult, String> {
    let ws = trusted_workspace(&state)?;
    let committed = blocking(move || git::commit(&ws, &message)).await?;
    super::revisions::tag_commit(&state, &committed.sha).await;
    Ok(committed)
}

#[tauri::command]
pub async fn cmd_git_log(
    state: State<'_, AppState>,
    limit: u32,
) -> Result<Vec<GitLogEntry>, String> {
    let ws = workspace(&state)?;
    blocking(move || git::history(&ws, limit)).await
}

#[tauri::command]
pub async fn cmd_git_branches(state: State<'_, AppState>) -> Result<Vec<GitBranchInfo>, String> {
    let ws = workspace(&state)?;
    blocking(move || git::branches(&ws)).await
}

/// Switching runs the repository's checkout hooks, so it needs a trusted folder like commit does.
#[tauri::command]
pub async fn cmd_git_switch_branch(
    state: State<'_, AppState>,
    name: String,
    create: bool,
) -> Result<GitRepoStatus, String> {
    let ws = trusted_workspace(&state)?;
    blocking(move || git::switch_branch(&ws, &name, create)).await
}

#[tauri::command]
pub async fn cmd_git_pull(
    state: State<'_, AppState>,
    strategy: GitPullStrategy,
) -> Result<GitSyncResult, String> {
    let ws = trusted_workspace(&state)?;
    let pulled = blocking(move || git::pull(&ws, strategy, &KeychainTokenStore)).await?;
    // A pull may have rewritten the open notebook.
    super::revisions::record_disk_state(&state, kernbook_storage::revisions::source::GIT).await;
    Ok(pulled)
}

#[tauri::command]
pub async fn cmd_git_push(state: State<'_, AppState>) -> Result<GitSyncResult, String> {
    let ws = trusted_workspace(&state)?;
    blocking(move || git::push(&ws, &KeychainTokenStore)).await
}

#[tauri::command]
pub async fn cmd_git_abort_sync(state: State<'_, AppState>) -> Result<GitSyncResult, String> {
    let ws = workspace(&state)?;
    blocking(move || git::abort_sync(&ws)).await
}

#[tauri::command]
pub async fn cmd_github_auth_status() -> Result<GitHubAuthState, String> {
    blocking(|| Ok(git::github_auth_state(&KeychainTokenStore))).await
}

#[tauri::command]
pub async fn cmd_github_device_flow_start(
    flows: State<'_, DeviceFlowRegistry>,
) -> Result<GitHubDeviceFlowChallenge, String> {
    let flows = flows.inner().clone();
    blocking(move || flows.start(&DeviceFlowConfig::github())).await
}

/// One token request per call; the UI calls again after the returned `interval_secs` while pending.
#[tauri::command]
pub async fn cmd_github_device_flow_poll(
    flows: State<'_, DeviceFlowRegistry>,
    flow_id: String,
) -> Result<GitHubDeviceFlowPoll, String> {
    let flows = flows.inner().clone();
    blocking(move || Ok(flows.poll(&DeviceFlowConfig::github(), &KeychainTokenStore, &flow_id)))
        .await
}

#[tauri::command]
pub async fn cmd_github_device_flow_cancel(
    flows: State<'_, DeviceFlowRegistry>,
    flow_id: String,
) -> Result<(), String> {
    flows.cancel(&flow_id);
    Ok(())
}

#[tauri::command]
pub async fn cmd_github_auth_disconnect() -> Result<(), String> {
    blocking(|| KeychainTokenStore.delete()).await
}
