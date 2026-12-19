//! Settings commands: caches, trusted workspaces and the passive update check.

use kernbook_runtime::background::BackgroundTaskActor;
use kernbook_runtime::manifest::types::{CacheStats, TrustedWorkspaceEntry};
use kernbook_runtime::manifest::{runtime_caches, trusted_entry};
use kernbook_runtime::updates::types::UpdateCheckResult;
use kernbook_runtime::updates::{LATEST_RELEASE_URL, check_for_updates};
use std::path::{Path, PathBuf};
use tauri::State;

use super::{AppState, app_data_dir};

/// Size of the SQLite file with its `-wal` and `-shm` companions.
fn sqlite_bytes(db: &Path) -> u64 {
    ["", "-wal", "-shm"]
        .iter()
        .filter_map(|suffix| {
            let mut name = db.as_os_str().to_owned();
            name.push(suffix);
            std::fs::metadata(PathBuf::from(name)).ok()
        })
        .map(|m| m.len())
        .sum()
}

#[tauri::command]
pub async fn cmd_get_cache_stats(state: State<'_, AppState>) -> Result<CacheStats, String> {
    let db = app_data_dir(&state.app)
        .ok_or_else(|| "the app data folder is unavailable".to_string())?
        .join("kernbook.db");
    tokio::task::spawn_blocking(move || CacheStats {
        output_cache_bytes: sqlite_bytes(&db),
        output_cache_path: db.to_string_lossy().into_owned(),
        runtime_caches: runtime_caches(),
    })
    .await
    .map_err(|e| e.to_string())
}

/// Deletes the cached cell outputs only and returns the bytes freed.
#[tauri::command]
pub async fn cmd_clear_output_cache(state: State<'_, AppState>) -> Result<u64, String> {
    state.db.clear_all_outputs().await
}

#[tauri::command]
pub async fn cmd_list_trusted_workspaces(
    state: State<'_, AppState>,
) -> Result<Vec<TrustedWorkspaceEntry>, String> {
    Ok(state
        .db
        .list_trusted_workspaces()
        .await?
        .into_iter()
        .map(|(path, at)| trusted_entry(path, at))
        .collect())
}

/// Removes the trust of `path`. When it is the open workspace, cells stop running right away.
#[tauri::command]
pub async fn cmd_revoke_trusted_workspace(
    state: State<'_, AppState>,
    background: State<'_, BackgroundTaskActor>,
    path: String,
) -> Result<(), String> {
    state.db.set_workspace_trusted(&path, false).await?;
    let revoked = std::fs::canonicalize(&path).unwrap_or_else(|_| PathBuf::from(&path));
    if state.workspace().is_some_and(|open| open == revoked) {
        super::revoke_trust(&state, &background).await;
    }
    Ok(())
}

/// Never fails: an unreachable or unreadable answer is reported as `unavailable`.
#[tauri::command]
pub async fn cmd_check_for_updates() -> Result<UpdateCheckResult, String> {
    let current = env!("CARGO_PKG_VERSION");
    tokio::task::spawn_blocking(move || check_for_updates(current, LATEST_RELEASE_URL))
        .await
        .map_err(|e| e.to_string())
}
