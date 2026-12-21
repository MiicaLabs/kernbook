//! IPC for the sidebar's workspace tree: list, create, rename, move and delete, all confined to the workspace folder.

use kernbook_runtime::background::BackgroundTaskActor;
use kernbook_runtime::workspace::{self, EntryKind, TreeNode, shared_echo_guard};
use std::path::{Path, PathBuf};
use tauri::State;

use super::AppState;

fn root_of(state: &AppState) -> Result<PathBuf, String> {
    state
        .workspace()
        .ok_or_else(|| "no workspace folder is open".to_string())
}

fn path_string(path: PathBuf) -> String {
    path.to_string_lossy().into_owned()
}

fn entry_kind(kind: &str) -> Result<EntryKind, String> {
    match kind {
        "folder" => Ok(EntryKind::Folder),
        "notebook" => Ok(EntryKind::Notebook),
        other => Err(format!("unknown entry kind '{other}'")),
    }
}

#[tauri::command]
pub async fn cmd_list_workspace_tree(state: State<'_, AppState>) -> Result<Vec<TreeNode>, String> {
    let root = root_of(&state)?;
    tokio::task::spawn_blocking(move || workspace::list_tree(&root).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn cmd_create_workspace_entry(
    state: State<'_, AppState>,
    parent: String,
    name: String,
    kind: String,
    locale: Option<String>,
) -> Result<String, String> {
    let root = root_of(&state)?;
    workspace::create_entry(
        &root,
        Path::new(&parent),
        &name,
        entry_kind(&kind)?,
        &shared_echo_guard(),
        locale.as_deref().unwrap_or("en"),
    )
    .map(path_string)
    .map_err(|e| e.to_string())
}

/// Carries what is keyed by path over to the new location: the cached runs, the recent list, the notebook
/// to reopen at launch. Tasks running for the old path are stopped, since their key would no longer match.
async fn follow_relocation(
    state: &AppState,
    background: &BackgroundTaskActor,
    from: &str,
    to: &str,
) -> Result<(), String> {
    background.stop_notebook_tasks(from).await;
    state.db.rename_notebook_path(from, to).await?;
    if let Some(last) = state.db.get_setting("last_notebook_path").await?
        && let Some(rest) = last.strip_prefix(from)
        && (rest.is_empty() || rest.starts_with('/'))
    {
        state
            .db
            .set_setting("last_notebook_path", &format!("{to}{rest}"))
            .await?;
    }
    Ok(())
}

#[tauri::command]
pub async fn cmd_rename_workspace_entry(
    state: State<'_, AppState>,
    background: State<'_, BackgroundTaskActor>,
    path: String,
    new_name: String,
) -> Result<String, String> {
    let root = root_of(&state)?;
    let renamed = workspace::rename_entry(&root, Path::new(&path), &new_name, &shared_echo_guard())
        .map(path_string)
        .map_err(|e| e.to_string())?;
    follow_relocation(&state, &background, &path, &renamed).await?;
    Ok(renamed)
}

/// Renames a notebook file in place; `.md` is kept when the name has no extension.
#[tauri::command]
pub async fn cmd_rename_notebook(
    state: State<'_, AppState>,
    background: State<'_, BackgroundTaskActor>,
    old_path: String,
    new_name: String,
) -> Result<String, String> {
    if !Path::new(&old_path).is_file() {
        return Err("only a notebook file can be renamed here".into());
    }
    cmd_rename_workspace_entry(state, background, old_path, new_name).await
}

#[tauri::command]
pub async fn cmd_move_workspace_entry(
    state: State<'_, AppState>,
    background: State<'_, BackgroundTaskActor>,
    path: String,
    new_parent: String,
) -> Result<String, String> {
    let root = root_of(&state)?;
    let moved = workspace::move_entry(
        &root,
        Path::new(&path),
        Path::new(&new_parent),
        &shared_echo_guard(),
    )
    .map(path_string)
    .map_err(|e| e.to_string())?;
    follow_relocation(&state, &background, &path, &moved).await?;
    Ok(moved)
}

#[tauri::command]
pub async fn cmd_delete_workspace_entry(
    state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    let root = root_of(&state)?;
    workspace::delete_entry(&root, Path::new(&path), &shared_echo_guard())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entry_kinds_come_from_the_ui_strings() {
        assert_eq!(entry_kind("folder"), Ok(EntryKind::Folder));
        assert_eq!(entry_kind("notebook"), Ok(EntryKind::Notebook));
        assert!(entry_kind("file").is_err());
    }
}
