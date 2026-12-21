//! IPC for a notebook's revision history. Revisions live in SQLite; the notebook file only changes when a
//! revision is restored, and the text it had before is kept as a revision first.

use std::path::{Path, PathBuf};

use kernbook_core::summarize_change;
use kernbook_storage::revisions::{Revision, source};
use serde::Serialize;
use tauri::State;

use super::{AppState, OpenedNotebook, open_parsed, shared_echo_guard};

/// A revision with the notebook text it holds.
#[derive(Debug, Serialize)]
pub struct RevisionDetail {
    pub revision: Revision,
    pub content: String,
}

fn key_of(path: &str) -> Option<String> {
    std::fs::canonicalize(path)
        .ok()
        .map(|p| p.to_string_lossy().into_owned())
}

/// Records `text` as the newest revision of the notebook at `path`. A history that cannot be written is
/// logged and never stops the save or the open that asked for it.
pub(super) async fn record_revision(
    state: &AppState,
    path: &Path,
    text: &str,
    origin: &str,
    restored_from: Option<i64>,
) -> Option<Revision> {
    let key = key_of(&path.to_string_lossy())?;
    let result = state
        .db
        .add_revision(&key, text.to_owned(), origin, restored_from, |old, new| {
            serde_json::to_string(&summarize_change(old, new)).unwrap_or_else(|_| "{}".into())
        })
        .await;
    match result {
        Ok(revision) => revision,
        Err(e) => {
            tracing::warn!("could not record a revision: {e}");
            None
        }
    }
}

/// Records what is on disk for the open notebook, if it differs from the newest revision: a pull, a
/// checkout or another editor changed the file.
pub(super) async fn record_disk_state(state: &AppState, origin: &str) {
    let Ok(Some(path)) = state.db.get_setting("last_notebook_path").await else {
        return;
    };
    if let Ok(text) = std::fs::read_to_string(&path) {
        record_revision(state, Path::new(&path), &text, origin, None).await;
    }
}

/// After a Git commit, marks the revision of the open notebook that holds the committed text.
pub(super) async fn tag_commit(state: &AppState, oid: &str) {
    let Ok(Some(path)) = state.db.get_setting("last_notebook_path").await else {
        return;
    };
    let (Some(key), Ok(text)) = (key_of(&path), std::fs::read_to_string(&path)) else {
        return;
    };
    if let Err(e) = state.db.tag_revision_git(&key, &text, oid).await {
        tracing::warn!("could not link a revision to its commit: {e}");
    }
}

fn notebook_key(path: &str) -> Result<String, String> {
    key_of(path).ok_or_else(|| "the notebook file is not on disk yet".to_owned())
}

#[tauri::command]
pub async fn cmd_list_revisions(
    state: State<'_, AppState>,
    notebook_path: String,
) -> Result<Vec<Revision>, String> {
    // A notebook that was never saved has no history.
    let Some(key) = key_of(&notebook_path) else {
        return Ok(Vec::new());
    };
    state.db.list_revisions(&key).await
}

#[tauri::command]
pub async fn cmd_get_revision(
    state: State<'_, AppState>,
    notebook_path: String,
    revision_id: i64,
) -> Result<RevisionDetail, String> {
    let key = notebook_key(&notebook_path)?;
    let (revision, content) = state
        .db
        .get_revision(&key, revision_id)
        .await?
        .ok_or_else(|| "that revision no longer exists".to_owned())?;
    Ok(RevisionDetail { revision, content })
}

#[tauri::command]
pub async fn cmd_rename_revision(
    state: State<'_, AppState>,
    notebook_path: String,
    revision_id: i64,
    title: String,
) -> Result<(), String> {
    let key = notebook_key(&notebook_path)?;
    if state.db.rename_revision(&key, revision_id, &title).await? {
        Ok(())
    } else {
        Err("that revision no longer exists".into())
    }
}

/// Makes the notebook file hold the text of `revision_id`. Nothing is lost: the text the file had is kept as
/// a revision first, and the restore becomes a new revision that grows from the one it went back to.
#[tauri::command]
pub async fn cmd_restore_revision(
    state: State<'_, AppState>,
    notebook_path: String,
    revision_id: i64,
) -> Result<OpenedNotebook, String> {
    let file = PathBuf::from(&notebook_path);
    let key = notebook_key(&notebook_path)?;
    let (_, content) = state
        .db
        .get_revision(&key, revision_id)
        .await?
        .ok_or_else(|| "that revision no longer exists".to_owned())?;
    if let Ok(current) = std::fs::read_to_string(&file) {
        record_revision(&state, &file, &current, source::EXTERNAL, None).await;
    }
    if let (Some(parent), Some(name)) = (file.parent(), file.file_name()) {
        let canonical_parent =
            std::fs::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf());
        shared_echo_guard().record(&canonical_parent.join(name));
    }
    kernbook_storage::fs::write_atomic(&file, &content).map_err(|e| e.to_string())?;
    record_revision(&state, &file, &content, source::RESTORE, Some(revision_id)).await;
    open_parsed(&state, &notebook_path, &content).await
}
