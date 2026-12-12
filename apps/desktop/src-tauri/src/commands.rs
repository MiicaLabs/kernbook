use kernbook_core::markdown::{parse_markdown_notebook, serialize_markdown_notebook};
use kernbook_core::{
    CrateDependency, DoctorCheck, ExecutionEvent, KernelDescriptor, NotebookDocument, SecretMeta,
};
use kernbook_runtime::session::Session;
use kernbook_runtime::setup::SetupEvent;
use kernbook_runtime::sql::SqlEngine;
use kernbook_storage::db::{DbWriter, Preferences};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::State;
use tauri::ipc::Channel;
use tokio::sync::Notify;

pub struct AppState {
    pub db: DbWriter,
    /// Folder listed in the sidebar, canonical; follows the last notebook opened or saved. None until one is chosen.
    pub workspace_dir: Mutex<Option<PathBuf>>,
    /// The one running kernel. The async lock is held while a kernel starts so two cells cannot start it twice.
    pub active_session: tokio::sync::Mutex<Option<Arc<Session>>>,
    /// Embedded DuckDB behind `sql` cells; its connection opens on the first query.
    pub sql: SqlEngine,
    /// Whether cells may run: the current workspace is in `trusted_workspaces`. Restricted Mode otherwise.
    pub trusted: AtomicBool,
    /// Cancel handle of the Auto-Configure run in progress; `Some` while one runs.
    pub setup_cancel: Mutex<Option<Arc<Notify>>>,
    /// Crates of the open notebook, loaded into a Rust kernel before it runs a cell.
    pub crates: Mutex<Vec<CrateDependency>>,
    /// `:dep` lines the running kernel has accepted; empty while no kernel runs.
    pub loaded_deps: Mutex<Vec<String>>,
}

impl AppState {
    fn workspace(&self) -> Option<PathBuf> {
        self.workspace_dir
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// Moves to `dir` and re-evaluates trust for it: restricted unless the user trusted that folder before.
    pub async fn set_workspace(&self, dir: PathBuf) {
        let dir = std::fs::canonicalize(&dir).unwrap_or(dir);
        // Tables belong to a workspace: a different folder starts with a fresh database.
        if self.workspace().as_ref() != Some(&dir) {
            self.sql.reset().await;
        }
        let trusted = match self.db.is_workspace_trusted(&dir.to_string_lossy()).await {
            Ok(trusted) => trusted,
            Err(e) => {
                tracing::warn!("could not read workspace trust: {e}");
                false
            }
        };
        *self.workspace_dir.lock().unwrap_or_else(|e| e.into_inner()) = Some(dir);
        self.trusted.store(trusted, Ordering::Relaxed);
    }

    /// Remembers the folder and notebook to reopen at the next launch.
    async fn remember(&self, dir: Option<&Path>, notebook: Option<&Path>) {
        for (key, path) in [
            ("last_workspace_dir", dir),
            ("last_notebook_path", notebook),
        ] {
            if let Some(path) = path
                && let Err(e) = self.db.set_setting(key, &path.to_string_lossy()).await
            {
                tracing::warn!("could not persist {key}: {e}");
            }
        }
    }

    fn cache_dir(&self) -> Option<PathBuf> {
        Some(self.workspace()?.join(".kernbook").join("cargo-target"))
    }
}

#[derive(Debug, Serialize)]
pub struct WorkspaceFile {
    pub name: String,
    pub path: String,
    pub kind: String,
}

#[derive(Debug, Serialize)]
pub struct RuntimeStatusSummary {
    pub workspace_dir: String,
    pub rustc_version: Option<String>,
    pub active_kernel: Option<String>,
    pub kernel_ready: bool,
    pub cargo_cache_bytes: u64,
    pub trusted: bool,
    pub sql_ready: bool,
}

fn check_scope(scope: &str) -> Result<(), String> {
    match scope {
        "Workspace" | "Global" => Ok(()),
        _ => Err(format!("unknown secret scope: {scope}")),
    }
}

fn is_markdown(path: &Path) -> bool {
    path.extension().is_some_and(|e| e == "md")
}

/// A name typed without an extension in the save dialog becomes `name.md`.
fn with_md_extension(path: PathBuf) -> PathBuf {
    if path.extension().is_none() {
        let mut name = path.into_os_string();
        name.push(".md");
        return PathBuf::from(name);
    }
    path
}

/// Returns the running session for `name`; starts it, stopping any other kernel, when needed.
async fn ensure_session(state: &AppState, name: &str) -> Result<Arc<Session>, String> {
    let mut slot = state.active_session.lock().await;
    if let Some(session) = slot.as_ref()
        && session.name == name
        && session.is_alive().await
    {
        return Ok(session.clone());
    }
    if let Some(old) = slot.take() {
        old.stop().await;
    }
    let spec = kernbook_runtime::kernels::spec_dir(&kernbook_runtime::kernels::search_dirs(), name)
        .ok_or_else(|| format!("kernel '{name}' is not installed in any Jupyter kernels folder"))?;
    let session = Arc::new(
        Session::start(name, &spec)
            .await
            .map_err(|e| e.to_string())?,
    );
    state
        .loaded_deps
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clear();
    *slot = Some(session.clone());
    Ok(session)
}

/// Like `ensure_session`, then loads the notebook's crates into a Rust kernel.
async fn ready_session(state: &AppState, name: &str) -> Result<Arc<Session>, String> {
    let session = ensure_session(state, name).await?;
    load_deps(state, &session).await?;
    Ok(session)
}

/// Sends `:dep` for each notebook crate the kernel has not loaded yet; the first failure stops the run.
async fn load_deps(state: &AppState, session: &Session) -> Result<(), String> {
    // A Rust kernel only, and never in Restricted Mode: `:dep` builds and runs crate code.
    if session.name != "rust" || !state.trusted.load(Ordering::Relaxed) {
        return Ok(());
    }
    let crates = state
        .crates
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clone();
    for dep in crates {
        let line = dep.dep_line()?;
        if state
            .loaded_deps
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains(&line)
        {
            continue;
        }
        let mut failure = None;
        session
            .execute(&line, |event| {
                if let ExecutionEvent::Error { ename, evalue, .. } = event {
                    failure = Some(format!("{ename}: {evalue}"));
                }
            })
            .await
            .map_err(|e| e.to_string())?;
        if let Some(reason) = failure {
            return Err(format!("could not add crate {}: {reason}", dep.name));
        }
        state
            .loaded_deps
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .push(line);
    }
    Ok(())
}

/// Stops the running kernel, if any.
pub async fn stop_active_session(state: &AppState) {
    let old = state.active_session.lock().await.take();
    if let Some(session) = old {
        session.stop().await;
    }
}

#[tauri::command]
pub async fn cmd_run_doctor() -> Vec<DoctorCheck> {
    kernbook_runtime::doctor::run_environment_checks().await
}

#[tauri::command]
pub fn cmd_discover_kernels() -> Vec<KernelDescriptor> {
    kernbook_runtime::kernels::discover_kernels(&kernbook_runtime::kernels::search_dirs())
}

#[tauri::command]
pub async fn cmd_list_workspace_files(
    state: State<'_, AppState>,
) -> Result<Vec<WorkspaceFile>, String> {
    let Some(dir) = state.workspace() else {
        return Ok(Vec::new());
    };
    tokio::task::spawn_blocking(move || {
        let files = kernbook_storage::fs::list_notebooks(&dir).map_err(|e| e.to_string())?;
        Ok(files
            .into_iter()
            .filter_map(|path| {
                Some(WorkspaceFile {
                    name: path.file_name()?.to_string_lossy().into_owned(),
                    kind: path.extension()?.to_string_lossy().into_owned(),
                    path: path.to_string_lossy().into_owned(),
                })
            })
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

// The webview may name any path; restrict it to user-picked files (dialog plugin) before opening untrusted content.
#[tauri::command]
pub async fn cmd_load_notebook(
    state: State<'_, AppState>,
    path: String,
) -> Result<NotebookDocument, String> {
    let file = PathBuf::from(&path);
    // No .ipynb codec yet: parsing the JSON as Markdown would corrupt it on save.
    if !is_markdown(&file) {
        return Err("only .md notebooks can be opened for now".into());
    }
    let text = std::fs::read_to_string(&file).map_err(|e| e.to_string())?;
    if let Some(parent) = file.parent() {
        state.set_workspace(parent.to_path_buf()).await;
    }
    state.remember(file.parent(), Some(&file)).await;
    Ok(parse_markdown_notebook(path, &text))
}

/// Writes the notebook and returns the path written, which gains `.md` when `doc.path` has no extension.
#[tauri::command]
pub async fn cmd_save_notebook(
    state: State<'_, AppState>,
    doc: NotebookDocument,
) -> Result<String, String> {
    let file = with_md_extension(PathBuf::from(&doc.path));
    if !is_markdown(&file) {
        return Err("only .md notebooks can be saved for now".into());
    }
    kernbook_storage::fs::write_atomic(&file, &serialize_markdown_notebook(&doc))
        .map_err(|e| e.to_string())?;
    if let Some(parent) = file.parent() {
        state.set_workspace(parent.to_path_buf()).await;
    }
    state.remember(file.parent(), Some(&file)).await;
    Ok(file.to_string_lossy().into_owned())
}

/// Reopens the notebook left open at the last quit, when its file still exists.
#[tauri::command]
pub async fn cmd_restore_session(
    state: State<'_, AppState>,
) -> Result<Option<NotebookDocument>, String> {
    let Some(path) = state.db.get_setting("last_notebook_path").await? else {
        return Ok(None);
    };
    if !Path::new(&path).is_file() {
        return Ok(None);
    }
    cmd_load_notebook(state, path).await.map(Some)
}

/// The user closed the notebook: do not reopen it at the next launch.
#[tauri::command]
pub async fn cmd_forget_notebook(state: State<'_, AppState>) -> Result<(), String> {
    state.db.delete_setting("last_notebook_path").await
}

/// Points the sidebar at another folder.
#[tauri::command]
pub async fn cmd_set_workspace_dir(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let dir = PathBuf::from(path);
    if !dir.is_dir() {
        return Err(format!("{} is not a folder", dir.display()));
    }
    state.remember(Some(&dir), None).await;
    state.set_workspace(dir).await;
    Ok(())
}

#[tauri::command]
pub async fn cmd_get_runtime_status(
    state: State<'_, AppState>,
) -> Result<RuntimeStatusSummary, String> {
    let cache_dir = state.cache_dir();
    let workspace_dir = state
        .workspace()
        .map(|dir| dir.to_string_lossy().into_owned())
        .unwrap_or_default();
    let rustc_version = tokio::process::Command::new("rustc")
        .arg("--version")
        .output()
        .await
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());
    let cargo_cache_bytes = match cache_dir {
        Some(dir) => {
            tokio::task::spawn_blocking(move || kernbook_storage::fs::dir_size_bytes(&dir))
                .await
                .unwrap_or(0)
        }
        None => 0,
    };

    let active_kernel = match state.active_session.lock().await.as_ref() {
        Some(session) => session.is_alive().await.then(|| session.name.clone()),
        None => None,
    };
    Ok(RuntimeStatusSummary {
        workspace_dir,
        rustc_version,
        kernel_ready: active_kernel.is_some(),
        active_kernel,
        cargo_cache_bytes,
        trusted: state.trusted.load(Ordering::Relaxed),
        sql_ready: state.sql.is_active(),
    })
}

/// Deletes the workspace's shared Cargo target cache and returns the bytes freed.
#[tauri::command]
pub async fn cmd_clean_cargo_cache(state: State<'_, AppState>) -> Result<u64, String> {
    let Some(cache_dir) = state.cache_dir() else {
        return Ok(0);
    };
    tokio::task::spawn_blocking(move || {
        let freed = kernbook_storage::fs::dir_size_bytes(&cache_dir);
        match std::fs::remove_dir_all(&cache_dir) {
            Ok(()) => Ok(freed),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(0),
            Err(e) => Err(e.to_string()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// Secret values live only in the macOS Keychain; SQLite keeps the non-sensitive index.

#[tauri::command]
pub async fn cmd_list_secrets(state: State<'_, AppState>) -> Result<Vec<SecretMeta>, String> {
    state
        .db
        .write(|conn| {
            let mut stmt = conn.prepare(
                "SELECT scope, key_name, masked_hint, last_used FROM secrets_meta ORDER BY key_name ASC",
            )?;
            let rows = stmt
                .query_map([], |row| {
                    Ok(SecretMeta {
                        scope: row.get(0)?,
                        key: row.get(1)?,
                        masked_hint: row.get(2)?,
                        last_used: row.get(3)?,
                    })
                })?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(rows)
        })
        .await
}

#[tauri::command]
pub async fn cmd_save_secret(
    state: State<'_, AppState>,
    scope: String,
    key: String,
    value: String,
) -> Result<SecretMeta, String> {
    check_scope(&scope)?;
    let key = key.trim().to_uppercase();
    if key.is_empty() || value.is_empty() {
        return Err("Secret key and value must not be empty".into());
    }

    let suffix: String = value
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    let meta = SecretMeta {
        key,
        scope,
        masked_hint: format!("••••••••••••{suffix}"),
        last_used: "Saved in Keychain".into(),
    };

    let (kc_scope, kc_key) = (meta.scope.clone(), meta.key.clone());
    tokio::task::spawn_blocking(move || {
        kernbook_storage::secrets::set_secret(&kc_scope, &kc_key, &value)
    })
    .await
    .map_err(|e| e.to_string())??;

    let row = meta.clone();
    state
        .db
        .write(move |conn| {
            conn.execute(
                "INSERT INTO secrets_meta (scope, key_name, masked_hint, last_used)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(scope, key_name) DO UPDATE SET
                   masked_hint = excluded.masked_hint,
                   last_used = excluded.last_used",
                (&row.scope, &row.key, &row.masked_hint, &row.last_used),
            )?;
            Ok(())
        })
        .await?;
    Ok(meta)
}

// keyring reads the Keychain without a Touch ID prompt; add an LAContext check before calling this a biometric reveal.
#[tauri::command]
pub async fn cmd_reveal_secret(scope: String, key: String) -> Result<String, String> {
    check_scope(&scope)?;
    tokio::task::spawn_blocking(move || {
        kernbook_storage::secrets::get_secret_for_runtime(&scope, &key)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn cmd_delete_secret(
    state: State<'_, AppState>,
    scope: String,
    key: String,
) -> Result<(), String> {
    check_scope(&scope)?;
    let (kc_scope, kc_key) = (scope.clone(), key.clone());
    tokio::task::spawn_blocking(move || {
        kernbook_storage::secrets::delete_secret(&kc_scope, &kc_key)
    })
    .await
    .map_err(|e| e.to_string())??;

    state
        .db
        .write(move |conn| {
            conn.execute(
                "DELETE FROM secrets_meta WHERE scope = ?1 AND key_name = ?2",
                (&scope, &key),
            )?;
            Ok(())
        })
        .await
}

/// Writes the Doctor checks, with the home directory replaced by `~`, to `dest_path`.
#[tauri::command]
pub async fn cmd_export_doctor_report(dest_path: String) -> Result<String, String> {
    let home = std::env::var("HOME").unwrap_or_default();
    let checks: Vec<DoctorCheck> = kernbook_runtime::doctor::run_environment_checks()
        .await
        .into_iter()
        .map(|mut c| {
            if !home.is_empty() {
                c.title = c.title.replace(&home, "~");
                c.detail = c.detail.replace(&home, "~");
            }
            c
        })
        .collect();

    let payload = serde_json::to_string_pretty(&serde_json::json!({
        "app": "kernbook",
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "checks": checks,
    }))
    .map_err(|e| e.to_string())?;

    let path = PathBuf::from(&dest_path);
    tokio::task::spawn_blocking(move || kernbook_storage::fs::write_atomic(&path, &payload))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    Ok(dest_path)
}

/// Runs the whitelisted setup `steps` and streams their output over `on_event`. One run at a time.
#[tauri::command]
pub async fn cmd_auto_configure(
    state: State<'_, AppState>,
    steps: Vec<String>,
    on_event: Channel<SetupEvent>,
) -> Result<(), String> {
    let cancel = Arc::new(Notify::new());
    {
        let mut slot = state.setup_cancel.lock().unwrap_or_else(|e| e.into_inner());
        if slot.is_some() {
            return Err("auto-configure is already running".into());
        }
        *slot = Some(cancel.clone());
    }
    let result = kernbook_runtime::setup::run_steps(&steps, &cancel, |event| {
        // A closed channel means the webview went away; the run still finishes.
        on_event.send(event).unwrap_or_default();
    })
    .await;
    *state.setup_cancel.lock().unwrap_or_else(|e| e.into_inner()) = None;
    result.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cmd_cancel_auto_configure(state: State<'_, AppState>) {
    let slot = state.setup_cancel.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(cancel) = slot.as_ref() {
        cancel.notify_one();
    }
}

/// Runs `code` on the `kernel_name` kernel, starting it on first use, and streams its events over `on_event`.
#[tauri::command]
pub async fn cmd_execute_cell(
    state: State<'_, AppState>,
    kernel_name: String,
    code: String,
    on_event: Channel<ExecutionEvent>,
) -> Result<(), String> {
    if !state.trusted.load(Ordering::Relaxed) {
        return Err("workspace is in Restricted Mode: trust it to run code".into());
    }
    // SQL runs in-process, but DuckDB can read local files, so it sits behind the same trust check above.
    if kernel_name == "sql" {
        // A notebook's folder is the workspace, so `'data.csv'` resolves next to the notebook.
        state.sql.set_search_dir(state.workspace());
        return state
            .sql
            .execute(&code, |event| {
                on_event.send(event).unwrap_or_default();
            })
            .await
            .map_err(|e| e.to_string());
    }
    let session = ready_session(&state, &kernel_name).await?;
    session
        .execute(&code, |event| {
            // A closed channel means the webview went away; the kernel run still finishes.
            on_event.send(event).unwrap_or_default();
        })
        .await
        .map_err(|e| e.to_string())
}

/// Starts the `name` kernel, replacing any other running kernel.
#[tauri::command]
pub async fn cmd_start_kernel(state: State<'_, AppState>, name: String) -> Result<(), String> {
    ready_session(&state, &name).await.map(|_| ())
}

/// Makes `crates` the notebook's crates and loads the new ones into the running Rust kernel.
/// Returns whether the kernel holds crates that are no longer wanted: EvCxR cannot unload them, so it must restart.
/// On failure the previous crates stay in force.
#[tauri::command]
pub async fn cmd_sync_crates(
    state: State<'_, AppState>,
    crates: Vec<CrateDependency>,
) -> Result<bool, String> {
    let wanted = crates
        .iter()
        .map(CrateDependency::dep_line)
        .collect::<Result<Vec<_>, _>>()?;
    let previous = std::mem::replace(
        &mut *state.crates.lock().unwrap_or_else(|e| e.into_inner()),
        crates,
    );
    let live = state.active_session.lock().await.clone();
    if let Some(session) = live
        && session.is_alive().await
        && let Err(e) = load_deps(&state, &session).await
    {
        *state.crates.lock().unwrap_or_else(|e| e.into_inner()) = previous;
        return Err(e);
    }
    let loaded = state.loaded_deps.lock().unwrap_or_else(|e| e.into_inner());
    Ok(loaded.iter().any(|line| !wanted.contains(line)))
}

#[tauri::command]
pub async fn cmd_restart_kernel(state: State<'_, AppState>) -> Result<(), String> {
    let name = state
        .active_session
        .lock()
        .await
        .as_ref()
        .map(|s| s.name.clone())
        .ok_or("no kernel is running")?;
    state.sql.reset().await;
    stop_active_session(&state).await;
    ready_session(&state, &name).await.map(|_| ())
}

/// Drops the SQL connection and its tables.
#[tauri::command]
pub async fn cmd_reset_sql(state: State<'_, AppState>) -> Result<(), String> {
    state.sql.reset().await;
    Ok(())
}

#[tauri::command]
pub async fn cmd_stop_kernel(state: State<'_, AppState>) -> Result<(), String> {
    state.sql.reset().await;
    stop_active_session(&state).await;
    Ok(())
}

#[tauri::command]
pub async fn cmd_interrupt_kernel(state: State<'_, AppState>) -> Result<(), String> {
    let sql_was_running = state.sql.interrupt();
    let session = state.active_session.lock().await.clone();
    match session {
        Some(session) => session.interrupt().await.map_err(|e| e.to_string()),
        None if sql_was_running => Ok(()),
        None => Err("no kernel is running".into()),
    }
}

#[tauri::command]
pub async fn cmd_get_preferences(state: State<'_, AppState>) -> Result<Preferences, String> {
    state.db.get_preferences().await
}

#[tauri::command]
pub async fn cmd_set_preferences(
    state: State<'_, AppState>,
    prefs: Preferences,
) -> Result<(), String> {
    state.db.set_preferences(prefs).await
}

/// Trusts or distrusts the current workspace folder, and remembers the choice for next time.
#[tauri::command]
pub async fn cmd_trust_workspace(
    state: State<'_, AppState>,
    trusted: bool,
) -> Result<bool, String> {
    let dir = state
        .workspace()
        .ok_or("open a folder or save the notebook first: trust applies to a folder")?;
    state
        .db
        .set_workspace_trusted(&dir.to_string_lossy(), trusted)
        .await?;
    state.trusted.store(trusted, Ordering::Relaxed);
    Ok(trusted)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scope_and_extension_guards() {
        assert!(check_scope("Workspace").is_ok());
        assert!(check_scope("Global").is_ok());
        assert!(check_scope("../etc").is_err());
        assert!(is_markdown(Path::new("a/b.md")));
        assert!(!is_markdown(Path::new("a/b.ipynb")));
    }

    #[test]
    fn save_dialog_names_gain_md_only_without_an_extension() {
        let md = |p: &str| with_md_extension(PathBuf::from(p));
        assert_eq!(md("/n/untitled"), PathBuf::from("/n/untitled.md"));
        assert_eq!(md("/n/a.md"), PathBuf::from("/n/a.md"));
        assert_eq!(md("/n/a.txt"), PathBuf::from("/n/a.txt"));
    }
}
