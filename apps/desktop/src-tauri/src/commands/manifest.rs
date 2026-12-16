//! Tauri commands for the `.kernbook` manifest. They only read and write that one file in the open
//! workspace; they never run anything and never touch Workspace Trust.

use kernbook_runtime::manifest::types::{
    ManifestReadResult, ManifestWriteResult, WorkspaceManifest,
};
use kernbook_runtime::manifest::{read_manifest, write_manifest};
use tauri::State;

use super::AppState;

fn workspace_root(state: &AppState) -> Result<std::path::PathBuf, String> {
    state
        .workspace()
        .ok_or_else(|| "no workspace open".to_string())
}

/// `None` when the workspace has no `.kernbook`.
#[tauri::command]
pub async fn cmd_read_workspace_manifest(
    state: State<'_, AppState>,
) -> Result<Option<ManifestReadResult>, String> {
    let root = workspace_root(&state)?;
    tokio::task::spawn_blocking(move || read_manifest(&root).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

/// Nothing is written while the returned `ok` is false.
#[tauri::command]
pub async fn cmd_write_workspace_manifest(
    state: State<'_, AppState>,
    manifest: WorkspaceManifest,
) -> Result<ManifestWriteResult, String> {
    let root = workspace_root(&state)?;
    tokio::task::spawn_blocking(move || write_manifest(&root, &manifest).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}
