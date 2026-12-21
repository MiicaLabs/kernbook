use crate::watcher::{WORKSPACE_FILES_CHANGED, WorkspaceWatcher};
use kernbook_core::markdown::{parse_markdown_notebook, serialize_markdown_notebook};
use kernbook_core::{
    Cell, CrateDependency, Dependency, DoctorCheck, ExecutionEvent, KernelDescriptor,
    NotebookDocument, SecretMeta, VariableInfo,
};
use kernbook_runtime::background::BackgroundTaskActor;
use kernbook_runtime::packages::EcosystemStatus;
use kernbook_runtime::pool::{AcquireRequest, KernelPool};
use kernbook_runtime::session::Session;
use kernbook_runtime::setup::SetupEvent;
use kernbook_runtime::spawner::JupyterSpawner;
use kernbook_runtime::sql::SqlEngine;
use kernbook_runtime::workspace::{WorkspaceTreeWatcher, shared_echo_guard};
use kernbook_storage::cache::{
    CachedOutput, MAX_OUTPUT_BYTES, REDACTED, RecentNotebook, redact_preview, source_hash,
};
use kernbook_storage::db::{DbWriter, Preferences};
use kernbook_storage::secrets::{self, KernelSecret};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;
use tauri::{Emitter, Manager, State};
use tokio::sync::Notify;
use zeroize::Zeroizing;

pub mod background;
pub mod cache;
pub mod dependencies;
pub mod git;
pub mod manifest;
pub mod revisions;
pub mod runtime;
pub mod updates;
pub mod window;
pub mod workspace;

/// Setting key: when Rust last ran, in Unix seconds. Decides whether an empty workspace warms a standby kernel.
const RUST_LAST_USED_KEY: &str = "rust_last_used_at";

pub struct AppState {
    pub db: DbWriter,
    pub app: tauri::AppHandle,
    /// Watch on `workspace_dir`; replaced, so the previous one stops, whenever the folder changes.
    pub watcher: Mutex<Option<WorkspaceWatcher>>,
    /// Recursive watch behind the folder tree; replaced together with `watcher`.
    pub tree_watcher: Mutex<Option<WorkspaceTreeWatcher>>,
    /// Folder listed in the sidebar, canonical; follows the last notebook opened or saved. None until one is chosen.
    pub workspace_dir: Mutex<Option<PathBuf>>,
    /// The one running kernel. The async lock is held while a kernel starts so two cells cannot start it twice.
    pub active_session: tokio::sync::Mutex<Option<Arc<Session>>>,
    /// Starts kernels and keeps a warm Rust one ready; every kernel of `active_session` came from it.
    pub pool: KernelPool<JupyterSpawner>,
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
    /// The running kernel was started with secrets in its environment.
    pub kernel_has_secrets: AtomicBool,
    /// The values injected into the running kernel's environment, kept (wiped on drop) to filter its outputs
    /// even after a secret is edited, deleted or becomes unreadable. Empty while no kernel runs.
    pub kernel_secret_values: Mutex<Vec<Zeroizing<String>>>,
    /// The open notebook's package state: its dependencies, the environment its kernels and tasks start with,
    /// and what each ecosystem's install is doing.
    pub packages: Mutex<PackageState>,
    /// Bumped whenever a new sync or a trust change supersedes the install in flight.
    pub package_epoch: std::sync::atomic::AtomicU64,
    /// Cancel handle of the install in flight.
    pub package_cancel: Mutex<Option<Arc<Notify>>>,
}

/// What the open notebook has asked for, and where its package installs stand.
#[derive(Default)]
pub struct PackageState {
    pub notebook: String,
    pub dependencies: Vec<Dependency>,
    pub env: Vec<(String, String)>,
    pub statuses: Vec<EcosystemStatus>,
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
        // Tables and kernel secrets belong to a workspace: a different folder starts with a fresh
        // database, and without a kernel that holds the previous folder's secrets.
        let changed = self.workspace().as_ref() != Some(&dir);
        if changed {
            self.sql.reset().await;
            if self.kernel_has_secrets.load(Ordering::Relaxed) {
                stop_active_session(self).await;
            }
        }
        let trusted = match self.db.is_workspace_trusted(&dir.to_string_lossy()).await {
            Ok(trusted) => trusted,
            Err(e) => {
                tracing::warn!("could not read workspace trust: {e}");
                false
            }
        };
        if changed {
            self.watch(&dir);
        }
        if let Err(e) = self
            .db
            .add_recent_workspace(&dir.to_string_lossy(), unix_now())
            .await
        {
            tracing::warn!("could not record the recent workspace: {e}");
        }
        *self.workspace_dir.lock().unwrap_or_else(|e| e.into_inner()) = Some(dir);
        self.trusted.store(trusted, Ordering::Relaxed);
        self.pool.set_trusted(trusted).await;
    }

    /// Makes the folder of an opened or saved notebook the workspace, unless the notebook already lives
    /// inside the current workspace (a subfolder keeps the root, its trust and its session).
    async fn enter_folder_of(&self, file: &Path) {
        let Some(parent) = file.parent() else { return };
        if let Some(root) = self.workspace()
            && is_inside(&root, parent)
        {
            return;
        }
        self.remember(Some(parent), None).await;
        self.set_workspace(parent.to_path_buf()).await;
    }

    /// Watches `dir` in place of the previous folder; a folder that cannot be watched only loses live refresh.
    fn watch(&self, dir: &Path) {
        let mut slot = self.watcher.lock().unwrap_or_else(|e| e.into_inner());
        // The old watch is released before the new one starts.
        *slot = None;
        let app = self.app.clone();
        *slot = WorkspaceWatcher::start(dir, move || {
            if let Err(e) = app.emit(WORKSPACE_FILES_CHANGED, ()) {
                tracing::warn!("could not report a workspace change: {e}");
            }
        })
        .map_err(|e| tracing::warn!("could not watch {}: {e}", dir.display()))
        .ok();
        let mut tree = self.tree_watcher.lock().unwrap_or_else(|e| e.into_inner());
        *tree = None;
        let app = self.app.clone();
        *tree = WorkspaceTreeWatcher::start(
            dir,
            move || {
                if let Err(e) = app.emit("workspace-tree-changed", ()) {
                    tracing::warn!("could not report a tree change: {e}");
                }
            },
            shared_echo_guard(),
        )
        .map_err(|e| tracing::warn!("could not watch the tree of {}: {e}", dir.display()))
        .ok();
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

    /// Puts the notebook first in the recent list; a failure only costs the list entry.
    async fn record_recent(&self, canonical_path: &str) {
        if let Err(e) = self
            .db
            .add_recent_notebook(canonical_path, unix_now())
            .await
        {
            tracing::warn!("could not record the recent notebook: {e}");
        }
    }

    /// Storage scope of the open folder's `Workspace` secrets; None with no folder open.
    fn workspace_secret_scope(&self) -> Option<String> {
        self.workspace().map(|dir| secrets::workspace_scope(&dir))
    }
}

fn unix_now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(0))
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
    pub trusted: bool,
    /// The open folder is `$HOME` or a shared location: trusting it needs a second confirmation.
    pub broad_workspace: bool,
    pub sql_ready: bool,
}

/// A cached cell run sent to the UI with the notebook that was just opened.
#[derive(Debug, Serialize)]
pub struct CachedCellOutput {
    pub cell_id: String,
    /// The cell's code changed since this run.
    pub stale: bool,
    pub execution_count: Option<i64>,
    pub duration_ms: i64,
    pub status: String,
    /// The run's `ExecutionEvent`s as stored. Not parsed back into the type: serde cannot read its `u128` field from a tagged enum.
    pub events: Vec<serde_json::Value>,
}

#[derive(Debug, Serialize)]
pub struct OpenedNotebook {
    #[serde(flatten)]
    pub doc: NotebookDocument,
    pub cached_outputs: Vec<CachedCellOutput>,
}

#[derive(Debug, Serialize)]
pub struct RecentWorkspaceEntry {
    /// The canonical path, which `cmd_open_workspace` accepts back.
    pub path: String,
    pub name: String,
    /// The folder with the home directory shown as `~`.
    pub dir: String,
    pub last_opened_at: i64,
    pub trusted: bool,
}

#[derive(Debug, Serialize)]
pub struct RecentNotebookEntry {
    pub path: String,
    pub name: String,
    /// The notebook's folder, with the home directory shown as `~`.
    pub dir: String,
    pub last_opened_at: i64,
}

/// Refuses `action` in Restricted Mode, where nothing may start or run the workspace's code.
fn require_trust(trusted: &AtomicBool, action: &str) -> Result<(), String> {
    if trusted.load(Ordering::Relaxed) {
        Ok(())
    } else {
        Err(format!(
            "workspace is in Restricted Mode: trust it to {action}"
        ))
    }
}

/// Whether `dir` is `root` or one of its subfolders; `root` is already canonical.
fn is_inside(root: &Path, dir: &Path) -> bool {
    std::fs::canonicalize(dir).is_ok_and(|dir| dir.starts_with(root))
}

/// The canonical form of `path`, which is the key of the output cache and the recent list.
/// None when there is no such file, as for a notebook not saved yet.
fn canonical(path: &str) -> Option<String> {
    std::fs::canonicalize(path)
        .ok()
        .map(|p| p.to_string_lossy().into_owned())
}

/// The events of a run, kept for the output cache until they outgrow what the cache would store.
#[derive(Default)]
struct RunEvents {
    kept: Vec<ExecutionEvent>,
    bytes: usize,
    oversized: bool,
}

impl RunEvents {
    fn push(&mut self, event: &ExecutionEvent) {
        if self.oversized || matches!(event, ExecutionEvent::Status { .. }) {
            return;
        }
        let size = serde_json::to_string(event).map_or(usize::MAX, |json| json.len() + 1);
        self.bytes = self.bytes.saturating_add(size);
        if self.bytes > MAX_OUTPUT_BYTES {
            // The cache refuses such a run anyway, so an endless stream stops growing this buffer.
            self.oversized = true;
            self.kept = Vec::new();
        } else {
            self.kept.push(event.clone());
        }
    }
}

/// The cache row for a finished run of the cell at `cell_index`. `Status` events are not worth keeping.
fn cache_row(
    cell_index: i64,
    code: &str,
    events: &[ExecutionEvent],
) -> Result<CachedOutput, String> {
    let execution_count = events.iter().find_map(|e| match e {
        ExecutionEvent::ExecuteResult {
            execution_count, ..
        } => i64::try_from(*execution_count).ok(),
        _ => None,
    });
    let duration_ms = events.iter().find_map(|e| match e {
        ExecutionEvent::Completed { duration_ms } => i64::try_from(*duration_ms).ok(),
        _ => None,
    });
    let failed = events
        .iter()
        .any(|e| matches!(e, ExecutionEvent::Error { .. }));
    Ok(CachedOutput {
        cell_index,
        source_hash: source_hash(code),
        execution_count,
        duration_ms: duration_ms.unwrap_or(0),
        status: if failed { "error" } else { "ok" }.into(),
        events_json: serde_json::to_string(events).map_err(|e| e.to_string())?,
    })
}

/// Matches cached rows to the cells of `doc`; a row whose cell is gone or whose events no longer parse is dropped.
fn hydrate(doc: &NotebookDocument, rows: Vec<CachedOutput>) -> Vec<CachedCellOutput> {
    rows.into_iter()
        .filter_map(|row| {
            let Cell::Code { id, source, .. } =
                doc.cells.get(usize::try_from(row.cell_index).ok()?)?
            else {
                return None;
            };
            Some(CachedCellOutput {
                cell_id: id.clone(),
                stale: source_hash(source) != row.source_hash,
                execution_count: row.execution_count,
                duration_ms: row.duration_ms,
                status: row.status,
                events: serde_json::from_str(&row.events_json).ok()?,
            })
        })
        .collect()
}

/// `folder` for display: the home directory is shown as `~`.
fn tilde(folder: &Path, home: &str) -> String {
    match folder.strip_prefix(home) {
        Ok(rest) if !home.is_empty() => match rest.to_string_lossy() {
            rest if rest.is_empty() => "~".to_string(),
            rest => format!("~/{rest}"),
        },
        _ => folder.to_string_lossy().into_owned(),
    }
}

fn recent_entry(recent: RecentNotebook, home: &str) -> RecentNotebookEntry {
    let path = Path::new(&recent.path);
    RecentNotebookEntry {
        name: path
            .file_name()
            .map_or_else(String::new, |n| n.to_string_lossy().into_owned()),
        dir: tilde(path.parent().unwrap_or(path), home),
        path: recent.path,
        last_opened_at: recent.last_opened_at,
    }
}

/// Drops the cached outputs a changed or deleted secret may have leaked into: every notebook for a
/// `Global` secret, those under the open folder for a `Workspace` one. A running kernel keeps the old value,
/// which `kernel_secret_values` still filters.
async fn purge_after_secret_change(state: &AppState, scope: &str) -> Result<(), String> {
    let prefix = match (scope, state.workspace()) {
        ("Global", _) => None,
        (_, Some(dir)) => Some(format!("{}/", dir.display())),
        (_, None) => return Ok(()),
    };
    state.db.clear_outputs_under(prefix.as_deref()).await
}

/// Storage scope for the UI's `scope`: `Workspace` secrets belong to the open folder.
fn secret_scope(scope: &str, workspace: Option<&str>) -> Result<String, String> {
    match scope {
        "Global" => Ok(secrets::GLOBAL.into()),
        "Workspace" => workspace
            .map(str::to_owned)
            .ok_or_else(|| "open a folder first: Workspace secrets belong to a folder".into()),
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

/// The Keychain secrets a kernel started now receives: none in Restricted Mode or when they cannot be read.
async fn kernel_secrets(state: &AppState) -> Vec<KernelSecret> {
    let trusted = state.trusted.load(Ordering::Relaxed);
    let workspace = state.workspace_secret_scope();
    let rows = if trusted {
        state
            .db
            .secret_rows(workspace.as_deref())
            .await
            .unwrap_or_else(|e| {
                tracing::warn!("could not list secrets: {e}");
                Vec::new()
            })
    } else {
        Vec::new()
    };
    tokio::task::spawn_blocking(move || {
        secrets::kernel_secrets(
            trusted,
            workspace.as_deref(),
            &rows,
            secrets::get_secret_for_runtime,
        )
    })
    .await
    .unwrap_or_default()
}

/// What a run's output must not carry: the values the running kernel started with plus every secret now
/// stored. None when one of the stored ones cannot be read, so that nothing is cached on a partial list.
async fn output_secret_values(state: &AppState) -> Option<Vec<Zeroizing<String>>> {
    let trusted = state.trusted.load(Ordering::Relaxed);
    let workspace = state.workspace_secret_scope();
    let rows = state
        .db
        .secret_rows(workspace.as_deref())
        .await
        .inspect_err(|e| tracing::warn!("could not list secrets: {e}"))
        .ok()?;
    let mut values = tokio::task::spawn_blocking(move || {
        secrets::active_secret_values(trusted, &rows, secrets::get_secret_for_runtime)
    })
    .await
    .ok()?
    .inspect_err(|e| tracing::warn!("{e}"))
    .ok()?;
    values.extend(
        state
            .kernel_secret_values
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .cloned(),
    );
    Some(values)
}

/// Kernelspecs of the standard Jupyter folders, then the `kernels` folder the app manages in its data directory.
fn kernel_search(app: &tauri::AppHandle) -> kernbook_runtime::kernels::KernelSearch {
    let search = kernbook_runtime::kernels::KernelSearch::new();
    match managed_kernels_dir(app) {
        Some(dir) => search.with_managed_dir(dir),
        None => search,
    }
}

/// The app's data folder, where Auto-Configure puts its tools, its Python environment and its kernelspecs.
fn app_data_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path()
        .app_data_dir()
        .map_err(|e| tracing::warn!("could not locate the app data folder: {e}"))
        .ok()
}

fn managed_kernels_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    app_data_dir(app).map(|dir| dir.join("kernels"))
}

/// Prefix of the error a run or a start returns when no kernel of a language is installed. The webview
/// adapter turns `runtime-missing:python` and `runtime-missing:rust` into a typed error.
const RUNTIME_MISSING: &str = "runtime-missing:";

/// The error for a kernel that is not installed: a machine-readable code for Python and Rust, a sentence otherwise.
fn missing_kernel(name: &str) -> String {
    match name {
        "rust" => format!("{RUNTIME_MISSING}rust"),
        n if n.starts_with("python") => format!("{RUNTIME_MISSING}python"),
        "deno" => {
            "Deno is not installed or is older than 1.37. The Doctor shows how to install it."
                .into()
        }
        "gonb" => {
            "The Go kernel (gonb) is not installed. The Doctor shows how to install it.".into()
        }
        _ => format!("The '{name}' kernel is not available on this machine."),
    }
}

/// The message for a kernel that could not be started.
fn start_error(name: &str, error: kernbook_runtime::Error) -> String {
    match error {
        kernbook_runtime::Error::NotInstalled(_) => missing_kernel(name),
        other => other.to_string(),
    }
}

/// Returns the running session for `name`; starts it for `notebook`, stopping any other kernel, when needed.
/// The running kernel is stopped only once the new one is up: a missing kernelspec leaves it alone.
async fn ensure_session(
    state: &AppState,
    name: &str,
    notebook: &str,
) -> Result<Arc<Session>, String> {
    let mut slot = state.active_session.lock().await;
    if let Some(session) = slot.as_ref()
        && session.name == name
        && session.is_alive().await
    {
        return Ok(session.clone());
    }
    let secrets = kernel_secrets(state).await;
    let env: Vec<_> = secrets
        .iter()
        .map(|s| (s.key.clone(), s.value.clone()))
        .collect();
    let used: Vec<_> = secrets
        .iter()
        .map(|s| (s.scope.clone(), s.key.clone()))
        .collect();
    let injected: Vec<_> = secrets.iter().map(|s| s.value.clone()).collect();
    drop(secrets);
    // The pool wipes the values as soon as the kernel process has been spawned.
    let session = state
        .pool
        .acquire(AcquireRequest {
            language: name.to_string(),
            notebook_id: notebook.to_string(),
            env,
            extra_env: dependencies::kernel_package_env(state, name),
        })
        .await
        .map_err(|e| start_error(name, e))?;
    if let Some(old) = slot.take() {
        state.pool.release(&old).await;
    }
    state
        .kernel_has_secrets
        .store(!used.is_empty(), Ordering::Relaxed);
    *state
        .kernel_secret_values
        .lock()
        .unwrap_or_else(|e| e.into_inner()) = injected;
    if let Err(e) = state.db.mark_secrets_used(used, unix_now()).await {
        tracing::warn!("could not record the secrets' last use: {e}");
    }
    if name == "rust"
        && let Err(e) = state
            .db
            .set_setting(RUST_LAST_USED_KEY, &unix_now().to_string())
            .await
    {
        tracing::warn!("could not record that Rust was used: {e}");
    }
    state
        .loaded_deps
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clear();
    *slot = Some(session.clone());
    Ok(session)
}

/// Like `ensure_session`, then loads the notebook's crates into a Rust kernel.
async fn ready_session(
    state: &AppState,
    name: &str,
    notebook: &str,
) -> Result<Arc<Session>, String> {
    let session = ensure_session(state, name, notebook).await?;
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
    state.kernel_has_secrets.store(false, Ordering::Relaxed);
    state
        .kernel_secret_values
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .clear();
    if let Some(session) = old {
        state.pool.release(&session).await;
    }
}

#[tauri::command]
pub async fn cmd_run_doctor(app: tauri::AppHandle) -> Vec<DoctorCheck> {
    let mut checks =
        kernbook_runtime::doctor::run_environment_checks(managed_kernels_dir(&app)).await;
    // The Secret Service probe opens a D-Bus connection, which blocks.
    match tauri::async_runtime::spawn_blocking(kernbook_runtime::linux::linux_checks).await {
        Ok(linux) => checks.extend(linux),
        Err(e) => tracing::warn!("the Linux checks did not finish: {e}"),
    }
    // The Git check spawns `git` and `gh`, which blocks.
    match tauri::async_runtime::spawn_blocking(|| {
        kernbook_runtime::git::git_sync_doctor_check_with(&git::KeychainTokenStore)
    })
    .await
    {
        Ok(check) => checks.push(check),
        Err(e) => tracing::warn!("the Git check did not finish: {e}"),
    }
    checks
}

/// Setting key of the Settings document, one JSON object owned by the UI.
const USER_PREFERENCES_KEY: &str = "pref.user_json";
/// Upper bound for the Settings document, so a bug cannot fill the database.
const USER_PREFERENCES_MAX_BYTES: usize = 16 * 1024;

#[tauri::command]
pub async fn cmd_get_user_preferences(
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    state.db.get_setting(USER_PREFERENCES_KEY).await
}

#[tauri::command]
pub async fn cmd_set_user_preferences(
    state: State<'_, AppState>,
    json: String,
) -> Result<(), String> {
    if json.len() > USER_PREFERENCES_MAX_BYTES {
        return Err("preferences are too large".into());
    }
    if !serde_json::from_str::<serde_json::Value>(&json).is_ok_and(|v| v.is_object()) {
        return Err("preferences must be a JSON object".into());
    }
    state.db.set_setting(USER_PREFERENCES_KEY, &json).await
}

/// Opens an `http(s)` URL in the system browser; any other scheme is refused.
#[tauri::command]
pub fn cmd_open_external_url(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://"))
        || url.contains(char::is_whitespace)
    {
        return Err("only http and https links can be opened".into());
    }
    let opener = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener)
        .arg(&url)
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_discover_kernels(app: tauri::AppHandle) -> Vec<KernelDescriptor> {
    // Asking `jupyter` for its kernelspecs blocks, so it stays off the async threads.
    tauri::async_runtime::spawn_blocking(move || kernel_search(&app).discover())
        .await
        .unwrap_or_default()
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
) -> Result<OpenedNotebook, String> {
    let file = PathBuf::from(&path);
    // No .ipynb codec yet: parsing the JSON as Markdown would corrupt it on save.
    if !is_markdown(&file) {
        return Err("only .md notebooks can be opened for now".into());
    }
    let text = std::fs::read_to_string(&file).map_err(|e| e.to_string())?;
    state.enter_folder_of(&file).await;
    // The notebook being replaced leaves no tables or variables behind.
    reset_notebook_runtime(&state).await;
    state.remember(None, Some(&file)).await;
    revisions::record_revision(
        &state,
        &file,
        &text,
        kernbook_storage::revisions::source::EXTERNAL,
        None,
    )
    .await;
    open_parsed(&state, &path, &text).await
}

/// The notebook `text` of the file at `path`, with the cell runs the cache holds for it.
pub(crate) async fn open_parsed(
    state: &AppState,
    path: &str,
    text: &str,
) -> Result<OpenedNotebook, String> {
    let doc = parse_markdown_notebook(path, text);
    let mut cached_outputs = Vec::new();
    if let Some(key) = canonical(path) {
        state.record_recent(&key).await;
        match state.db.notebook_outputs(&key).await {
            Ok(rows) => cached_outputs = hydrate(&doc, rows),
            Err(e) => tracing::warn!("could not read cached outputs: {e}"),
        }
    }
    Ok(OpenedNotebook {
        doc,
        cached_outputs,
    })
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
    // Recorded before the write so the watcher drops the event this save causes.
    if let (Some(parent), Some(name)) = (file.parent(), file.file_name()) {
        let canonical_parent =
            std::fs::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf());
        shared_echo_guard().record(&canonical_parent.join(name));
    }
    let text = serialize_markdown_notebook(&doc);
    kernbook_storage::fs::write_atomic(&file, &text).map_err(|e| e.to_string())?;
    revisions::record_revision(
        &state,
        &file,
        &text,
        kernbook_storage::revisions::source::SAVE,
        None,
    )
    .await;
    state.enter_folder_of(&file).await;
    state.remember(None, Some(&file)).await;
    if let Some(key) = canonical(&file.to_string_lossy()) {
        state.record_recent(&key).await;
    }
    Ok(file.to_string_lossy().into_owned())
}

/// Reopens the notebook left open at the last quit, when its file still exists.
#[tauri::command]
pub async fn cmd_restore_session(
    state: State<'_, AppState>,
) -> Result<Option<OpenedNotebook>, String> {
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
pub async fn cmd_forget_notebook(
    state: State<'_, AppState>,
    background: State<'_, BackgroundTaskActor>,
) -> Result<(), String> {
    if let Some(path) = state.db.get_setting("last_notebook_path").await? {
        background.stop_notebook_tasks(&path).await;
    }
    reset_notebook_runtime(&state).await;
    state.db.delete_setting("last_notebook_path").await
}

/// Drops what the previous notebook's cells left behind: the SQL tables and the running kernel.
async fn reset_notebook_runtime(state: &AppState) {
    state.sql.reset().await;
    stop_active_session(state).await;
    dependencies::clear(state);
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

/// Folders opened lately, latest first, with their current trust; folders gone from the disk are left out.
#[tauri::command]
pub async fn cmd_list_recent_workspaces(
    state: State<'_, AppState>,
) -> Result<Vec<RecentWorkspaceEntry>, String> {
    let home = std::env::var("HOME").unwrap_or_default();
    Ok(state
        .db
        .list_recent_workspaces()
        .await?
        .into_iter()
        .map(|w| {
            let folder = Path::new(&w.path);
            RecentWorkspaceEntry {
                name: folder
                    .file_name()
                    .map_or_else(String::new, |n| n.to_string_lossy().into_owned()),
                dir: tilde(folder, &home),
                path: w.path,
                last_opened_at: w.last_opened_at,
                trusted: w.trusted,
            }
        })
        .collect())
}

/// Reopens a folder from the recent list. Any other path is refused: the webview cannot point the host at
/// an arbitrary folder, and trust is read back from the store, never granted here.
#[tauri::command]
pub async fn cmd_open_workspace(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let dir = std::fs::canonicalize(&path).map_err(|_| format!("{path} is no longer there"))?;
    if !dir.is_dir() || !state.db.is_recent_workspace(&dir.to_string_lossy()).await? {
        return Err(format!("{path} is not a recent workspace"));
    }
    state.remember(Some(&dir), None).await;
    state.set_workspace(dir).await;
    Ok(())
}

#[tauri::command]
pub async fn cmd_remove_recent_workspace(
    state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    state.db.remove_recent_workspace(&path).await
}

#[tauri::command]
pub async fn cmd_get_onboarding_completed(state: State<'_, AppState>) -> Result<bool, String> {
    state.db.onboarding_completed().await
}

#[tauri::command]
pub async fn cmd_set_onboarding_completed(state: State<'_, AppState>) -> Result<(), String> {
    state.db.set_onboarding_completed().await
}

const DEFAULT_FOLDER_KEY: &str = "default_folder";

/// The folder new notebooks are saved into: the user's choice while it still exists, else `~/Documents/Kernbook`.
fn default_folder(stored: Option<String>, home: &std::ffi::OsStr) -> PathBuf {
    stored.filter(|path| Path::new(path).is_dir()).map_or_else(
        || PathBuf::from(home).join("Documents").join("Kernbook"),
        PathBuf::from,
    )
}

/// With `create`, the folder is made when missing so the save dialog can open in it.
#[tauri::command]
pub async fn cmd_get_default_folder(
    state: State<'_, AppState>,
    create: Option<bool>,
) -> Result<String, String> {
    let home = std::env::var_os("HOME").ok_or("HOME is not set")?;
    let dir = default_folder(state.db.get_setting(DEFAULT_FOLDER_KEY).await?, &home);
    if create == Some(true) {
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    }
    Ok(dir.to_string_lossy().into_owned())
}

/// Keeps `path` as the default folder and tells whether it is empty, so onboarding offers trust only for a new one.
#[tauri::command]
pub async fn cmd_set_default_folder(
    state: State<'_, AppState>,
    path: String,
) -> Result<bool, String> {
    let mut entries =
        std::fs::read_dir(&path).map_err(|e| format!("{path} is not a folder: {e}"))?;
    state.db.set_setting(DEFAULT_FOLDER_KEY, &path).await?;
    Ok(entries.next().is_none())
}

/// Shows the workspace folder in Finder. Only lists it: nothing in the folder is run, so Restricted Mode allows it.
#[tauri::command]
pub async fn cmd_open_workspace_folder(state: State<'_, AppState>) -> Result<(), String> {
    let dir = state.workspace().ok_or("No folder is open")?;
    // Resolved again: the folder may have been moved or deleted since it was chosen.
    let dir = tokio::fs::canonicalize(&dir)
        .await
        .map_err(|e| format!("Cannot open {}: {e}", dir.display()))?;
    if !dir.is_dir() {
        return Err(format!("{} is not a folder", dir.display()));
    }
    // No shell: the absolute path is one argument of `open`.
    let status = tokio::process::Command::new("open")
        .arg(&dir)
        .status()
        .await
        .map_err(|e| format!("Could not run open: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("Finder could not open {}", dir.display()))
    }
}

/// Notebooks opened or saved lately, latest first; files gone from the disk are left out.
#[tauri::command]
pub async fn cmd_list_recent_notebooks(
    state: State<'_, AppState>,
) -> Result<Vec<RecentNotebookEntry>, String> {
    let home = std::env::var("HOME").unwrap_or_default();
    Ok(state
        .db
        .list_recent_notebooks()
        .await?
        .into_iter()
        .map(|recent| recent_entry(recent, &home))
        .collect())
}

#[tauri::command]
pub async fn cmd_remove_recent_notebook(
    state: State<'_, AppState>,
    path: String,
) -> Result<(), String> {
    state.db.remove_recent_notebook(&path).await
}

/// Forgets the cached output of the cell at `cell_index` in the notebook at `notebook_path`.
#[tauri::command]
pub async fn cmd_clear_cell_output(
    state: State<'_, AppState>,
    notebook_path: String,
    cell_index: i64,
) -> Result<(), String> {
    match canonical(&notebook_path) {
        Some(key) => state.db.clear_cell_output(&key, cell_index).await,
        None => Ok(()),
    }
}

#[tauri::command]
pub async fn cmd_get_runtime_status(
    state: State<'_, AppState>,
) -> Result<RuntimeStatusSummary, String> {
    let workspace_dir = state
        .workspace()
        .map(|dir| dir.to_string_lossy().into_owned())
        .unwrap_or_default();
    let rustc_version = kernbook_runtime::toolpath::command("rustc")
        .arg("--version")
        .output()
        .await
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string());

    let active_kernel = match state.active_session.lock().await.as_ref() {
        Some(session) => session.is_alive().await.then(|| session.name.clone()),
        None => None,
    };
    Ok(RuntimeStatusSummary {
        workspace_dir,
        rustc_version,
        kernel_ready: active_kernel.is_some(),
        active_kernel,
        trusted: state.trusted.load(Ordering::Relaxed),
        broad_workspace: state
            .workspace()
            .is_some_and(|dir| is_broad_folder(&dir, std::env::var_os("HOME").as_deref())),
        sql_ready: state.sql.is_active(),
    })
}

// Secret values live only in the macOS Keychain; SQLite keeps the non-sensitive index.

/// The `Global` secrets and those of the open folder, never another folder's.
#[tauri::command]
pub async fn cmd_list_secrets(state: State<'_, AppState>) -> Result<Vec<SecretMeta>, String> {
    let rows = state
        .db
        .secret_rows(state.workspace_secret_scope().as_deref())
        .await?;
    Ok(rows
        .into_iter()
        .map(|row| SecretMeta {
            scope: if row.scope == secrets::GLOBAL {
                "Global"
            } else {
                "Workspace"
            }
            .into(),
            key: row.key,
            masked_hint: row.masked_hint,
            last_used: row.last_used,
        })
        .collect())
}

#[tauri::command]
pub async fn cmd_save_secret(
    state: State<'_, AppState>,
    scope: String,
    key: String,
    value: String,
) -> Result<SecretMeta, String> {
    let storage_scope = secret_scope(&scope, state.workspace_secret_scope().as_deref())?;
    let key = key.trim().to_uppercase();
    secrets::validate_secret_name(&key)?;
    if value.is_empty() {
        return Err("Secret value must not be empty".into());
    }

    let suffix: String = value
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    let masked_hint = format!("••••••••••••{suffix}");

    let (kc_scope, kc_key) = (storage_scope.clone(), key.clone());
    tokio::task::spawn_blocking(move || secrets::set_secret(&kc_scope, &kc_key, &value))
        .await
        .map_err(|e| e.to_string())??;

    purge_after_secret_change(&state, &scope).await?;
    let (row_scope, row_key, row_hint) = (storage_scope, key.clone(), masked_hint.clone());
    state
        .db
        .write(move |conn| {
            conn.execute(
                "INSERT INTO secrets_meta (scope, key_name, masked_hint, last_used)
                 VALUES (?1, ?2, ?3, '')
                 ON CONFLICT(scope, key_name) DO UPDATE SET masked_hint = excluded.masked_hint",
                (&row_scope, &row_key, &row_hint),
            )?;
            Ok(())
        })
        .await?;
    Ok(SecretMeta {
        key,
        scope,
        masked_hint,
        last_used: None,
    })
}

/// Returns a secret's value once the owner has authenticated with Touch ID or the session password.
/// The value is wiped from memory once it has been serialized for the webview.
#[tauri::command]
pub async fn cmd_reveal_secret(
    state: State<'_, AppState>,
    scope: String,
    key: String,
) -> Result<Zeroizing<String>, String> {
    let storage_scope = secret_scope(&scope, state.workspace_secret_scope().as_deref())?;
    tokio::task::spawn_blocking(move || {
        crate::auth::reveal_after(
            || crate::auth::authenticate("Authenticate to reveal a secret in kernbook"),
            || secrets::get_secret_for_runtime(&storage_scope, &key),
        )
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
    let storage_scope = secret_scope(&scope, state.workspace_secret_scope().as_deref())?;
    let (kc_scope, kc_key) = (storage_scope.clone(), key.clone());
    tokio::task::spawn_blocking(move || secrets::delete_secret(&kc_scope, &kc_key))
        .await
        .map_err(|e| e.to_string())??;

    purge_after_secret_change(&state, &scope).await?;
    state
        .db
        .write(move |conn| {
            conn.execute(
                "DELETE FROM secrets_meta WHERE scope = ?1 AND key_name = ?2",
                (&storage_scope, &key),
            )?;
            Ok(())
        })
        .await
}

/// Writes the Doctor checks, with the home directory replaced by `~`, to `dest_path`.
#[tauri::command]
pub async fn cmd_export_doctor_report(
    app: tauri::AppHandle,
    dest_path: String,
) -> Result<String, String> {
    let home = std::env::var("HOME").unwrap_or_default();
    let checks: Vec<DoctorCheck> =
        kernbook_runtime::doctor::run_environment_checks(managed_kernels_dir(&app))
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
    app: tauri::AppHandle,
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
    let result = match app_data_dir(&app) {
        Some(app_dir) => {
            kernbook_runtime::setup::run_steps(
                &steps,
                &app_dir,
                &kernbook_runtime::toolpath::sidecar_dir(),
                &cancel,
                |event| {
                    // A closed channel means the webview went away; the run still finishes.
                    on_event.send(event).unwrap_or_default();
                },
            )
            .await
        }
        None => Err(kernbook_runtime::Error::Kernel(
            "the app data folder is not available".into(),
        )),
    };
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
/// With `notebook_path` and `cell_index` (the cell's position), a finished run is also cached in SQLite.
#[tauri::command]
pub async fn cmd_execute_cell(
    state: State<'_, AppState>,
    kernel_name: String,
    code: String,
    notebook_path: Option<String>,
    cell_index: Option<i64>,
    on_event: Channel<ExecutionEvent>,
) -> Result<(), String> {
    require_trust(&state.trusted, "run code")?;
    let mut events = RunEvents::default();
    // A closed channel means the webview went away; the run still finishes.
    let mut forward = |event: ExecutionEvent| {
        events.push(&event);
        on_event.send(event).unwrap_or_default();
    };
    // SQL runs in-process, but DuckDB can read local files, so it sits behind the same trust check above.
    if kernel_name == "sql" {
        // A notebook's folder is the workspace, so `'data.csv'` resolves next to the notebook.
        state.sql.set_search_dir(state.workspace());
        state.sql.execute(&code, &mut forward).await
    } else {
        let notebook = notebook_path.as_deref().unwrap_or_default();
        let session = ready_session(&state, &kernel_name, notebook).await?;
        let started = std::time::Instant::now();
        let ran = session.execute(&code, &mut forward).await;
        let elapsed = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        state.pool.note_user_cell(&session, elapsed).await;
        ran
    }
    .map_err(|e| e.to_string())?;

    if let (Some(key), Some(index)) = (notebook_path.as_deref().and_then(canonical), cell_index) {
        if events.oversized {
            // The previous run must not come back as this cell's output either.
            if let Err(e) = state.db.clear_cell_output(&key, index).await {
                tracing::warn!("could not clear the cell output: {e}");
            }
            return Ok(());
        }
        match cache_row(index, &code, &events.kept) {
            Ok(row) => {
                // None (a secret could not be read) leaves the run uncached.
                let secrets = output_secret_values(&state).await;
                let values: Option<Vec<&str>> = secrets
                    .as_ref()
                    .map(|s| s.iter().map(|v| v.as_str()).collect());
                let stored = state
                    .db
                    .put_cell_output_unless_secret(&key, row, values.as_deref())
                    .await;
                drop(values);
                drop(secrets);
                if let Err(e) = stored {
                    tracing::warn!("could not cache the cell output: {e}");
                }
            }
            Err(e) => tracing::warn!("could not serialize the cell output: {e}"),
        }
    }
    Ok(())
}

/// Starts the `name` kernel, replacing any other running kernel.
#[tauri::command]
pub async fn cmd_start_kernel(state: State<'_, AppState>, name: String) -> Result<(), String> {
    require_trust(&state.trusted, "start a kernel")?;
    ready_session(&state, &name, "").await.map(|_| ())
}

/// Makes `crates` the notebook's crates and loads the new ones into the running Rust kernel.
/// Returns whether the kernel holds crates that are no longer wanted: EvCxR cannot unload them, so it must restart.
/// On failure the previous crates stay in force.
pub(crate) async fn apply_crates(
    state: &AppState,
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
        && let Err(e) = load_deps(state, &session).await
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
    // A kernel kept from a trusted folder must not be started again in an untrusted one.
    require_trust(&state.trusted, "restart the kernel")?;
    state.sql.reset().await;
    stop_active_session(&state).await;
    ready_session(&state, &name, "").await.map(|_| ())
}

/// The SQL tables and views, plus the variables of the running kernel when it is idle.
/// A kernel that is starting or running a cell is skipped rather than waited for or interrupted.
#[tauri::command]
pub async fn cmd_list_variables(state: State<'_, AppState>) -> Result<Vec<VariableInfo>, String> {
    require_trust(&state.trusted, "inspect variables")?;
    let mut variables = state.sql.list_variables().await.unwrap_or_else(|e| {
        tracing::warn!("could not list SQL tables: {e}");
        Vec::new()
    });
    let session = state
        .active_session
        .try_lock()
        .ok()
        .and_then(|slot| slot.clone());
    if let Some(session) = session
        && session.is_alive().await
    {
        match session.variables().await {
            Ok(found) => variables.extend(found),
            Err(e) => tracing::warn!("could not list kernel variables: {e}"),
        }
    }
    if variables.iter().any(|v| !v.value_preview.is_empty()) {
        redact_previews(
            &mut variables,
            output_secret_values(&state).await.as_deref(),
        );
    }
    Ok(variables)
}

/// Keeps secret values out of the Variables panel. With `None` (a stored secret could not be read) every
/// preview is hidden, as nothing can be checked.
fn redact_previews(variables: &mut [VariableInfo], secrets: Option<&[Zeroizing<String>]>) {
    for variable in variables.iter_mut().filter(|v| !v.value_preview.is_empty()) {
        variable.value_preview = match secrets {
            Some(values) => {
                let values: Vec<&str> = values.iter().map(|s| s.as_str()).collect();
                redact_preview(&variable.value_preview, &values)
            }
            None => REDACTED.to_owned(),
        };
    }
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

/// Folders shared with other software or too wide to vouch for as a whole: `$HOME`, the
/// user's Downloads/Desktop/Documents, temp dirs and the filesystem root.
fn is_broad_folder(dir: &Path, home: Option<&std::ffi::OsStr>) -> bool {
    let shared = [
        "/",
        "/tmp",
        "/private/tmp",
        "/var/tmp",
        "/private/var/tmp",
        "/Users",
    ];
    if shared.iter().any(|p| dir == Path::new(p)) {
        return true;
    }
    home.map(Path::new).is_some_and(|h| {
        dir == h
            || ["Downloads", "Desktop", "Documents"]
                .iter()
                .any(|d| dir == h.join(d))
    })
}

/// Trusts or distrusts the current workspace folder, and remembers the choice for next time.
/// Trusting a broad folder is refused unless `confirm_broad` says the user confirmed it.
#[tauri::command]
pub async fn cmd_trust_workspace(
    state: State<'_, AppState>,
    background: State<'_, BackgroundTaskActor>,
    trusted: bool,
    confirm_broad: Option<bool>,
) -> Result<bool, String> {
    let dir = state
        .workspace()
        .ok_or("open a folder or save the notebook first: trust applies to a folder")?;
    if trusted
        && confirm_broad != Some(true)
        && is_broad_folder(&dir, std::env::var_os("HOME").as_deref())
    {
        return Err(format!(
            "{} is a broad folder: trusting it needs an explicit confirmation",
            dir.display()
        ));
    }
    state
        .db
        .set_workspace_trusted(&dir.to_string_lossy(), trusted)
        .await?;
    if trusted {
        state.trusted.store(true, Ordering::Relaxed);
        state.pool.set_trusted(true).await;
        background.set_trusted(true);
    } else {
        revoke_trust(&state, &background).await;
    }
    Ok(trusted)
}

/// Puts the open workspace in Restricted Mode and stops everything that runs its code.
pub(crate) async fn revoke_trust(state: &AppState, background: &BackgroundTaskActor) {
    state.trusted.store(false, Ordering::Relaxed);
    state.pool.set_trusted(false).await;
    dependencies::stop_installs(state);
    background.on_trust_revoked().await;
    // A kernel started while trusted may hold secrets: no process outlives the trust it got them under.
    state.sql.reset().await;
    stop_active_session(state).await;
}

const STARTER_NOTEBOOK: &str = include_str!("welcome.md");
const STARTER_NOTEBOOK_FR: &str = include_str!("welcome.fr.md");
const RUNBOOK_NOTEBOOK: &str = include_str!("runbook.md");

/// The first notebook onboarding offers to open.
#[derive(Debug, Clone, Copy, Default, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StarterTemplate {
    #[default]
    Welcome,
    Runbook,
    Blank,
}

impl StarterTemplate {
    /// The file name and content; the Welcome guide follows the interface language (`"fr"` or English).
    fn file(self, locale: &str) -> (&'static str, &'static str) {
        match self {
            Self::Welcome if locale == "fr" => ("welcome.md", STARTER_NOTEBOOK_FR),
            Self::Welcome => ("welcome.md", STARTER_NOTEBOOK),
            Self::Runbook => ("runbook.md", RUNBOOK_NOTEBOOK),
            Self::Blank if locale == "fr" => ("untitled.md", "# Sans titre\n"),
            Self::Blank => ("untitled.md", "# Untitled\n"),
        }
    }
}

/// Writes the template's file in `dir` unless it already exists; returns its path and whether `dir` existed before.
fn ensure_starter(
    dir: &Path,
    template: StarterTemplate,
    locale: &str,
) -> std::io::Result<(PathBuf, bool)> {
    let existed = dir.exists();
    let (name, content) = template.file(locale);
    let file = dir.join(name);
    if !file.exists() {
        kernbook_storage::fs::write_atomic(&file, content)?;
    }
    Ok((file, existed))
}

/// `welcome.md` lives in the folder new notebooks are saved into (Settings → Storage).
async fn starter_dir(state: &AppState) -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME").ok_or("HOME is not set")?;
    Ok(default_folder(
        state.db.get_setting(DEFAULT_FOLDER_KEY).await?,
        &home,
    ))
}

/// Whether `welcome.md` is already there, so Home can offer to open it or to create it.
#[tauri::command]
pub async fn cmd_starter_exists(state: State<'_, AppState>) -> Result<bool, String> {
    Ok(starter_dir(&state).await?.join("welcome.md").is_file())
}

/// Opens the template's notebook, creating it when missing, in the default folder or, with `in_workspace`, in the
/// open folder. The folder is trusted only when `trust` is set and this call created it: a folder that was already
/// there stays in Restricted Mode.
#[tauri::command]
pub async fn cmd_create_starter_workspace(
    state: State<'_, AppState>,
    background: State<'_, BackgroundTaskActor>,
    trust: bool,
    template: Option<StarterTemplate>,
    in_workspace: Option<bool>,
    locale: Option<String>,
) -> Result<OpenedNotebook, String> {
    let dir = if in_workspace.unwrap_or(false) {
        state.workspace().ok_or("No folder is open")?
    } else {
        starter_dir(&state).await?
    };
    let (file, existed) = ensure_starter(
        &dir,
        template.unwrap_or_default(),
        locale.as_deref().unwrap_or("en"),
    )
    .map_err(|e| e.to_string())?;
    let opened = cmd_load_notebook(state.clone(), file.to_string_lossy().into_owned()).await?;
    if trust && !existed {
        cmd_trust_workspace(state, background, true, None).await?;
    }
    Ok(opened)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn restricted_mode_refuses_with_the_action_named() {
        let trusted = AtomicBool::new(false);
        assert_eq!(
            require_trust(&trusted, "restart the kernel"),
            Err("workspace is in Restricted Mode: trust it to restart the kernel".into())
        );
        trusted.store(true, Ordering::Relaxed);
        assert_eq!(require_trust(&trusted, "restart the kernel"), Ok(()));
    }

    #[test]
    fn run_events_stop_buffering_past_the_cache_limit() {
        let chunk = |text: String| ExecutionEvent::Stream {
            stream: kernbook_core::StreamKind::Stdout,
            text,
        };
        let mut events = RunEvents::default();
        events.push(&ExecutionEvent::Status {
            status: kernbook_core::KernelStatus::Busy,
        });
        events.push(&chunk("hi\n".into()));
        assert_eq!(events.kept.len(), 1, "status events are not kept");

        events.push(&chunk("x".repeat(MAX_OUTPUT_BYTES)));
        assert!(events.oversized);
        assert!(events.kept.is_empty());
        events.push(&chunk("late\n".into()));
        assert!(
            events.kept.is_empty(),
            "nothing is kept once the run is too big"
        );
    }

    #[test]
    fn a_subfolder_of_the_workspace_is_inside_it() -> std::io::Result<()> {
        let tmp = tempfile::tempdir()?;
        let root = std::fs::canonicalize(tmp.path())?;
        let sub = root.join("demo");
        std::fs::create_dir(&sub)?;
        assert!(is_inside(&root, &root));
        assert!(is_inside(&root, &sub));
        assert!(!is_inside(&sub, &root));
        assert!(!is_inside(&root, &root.join("missing")));
        Ok(())
    }

    #[test]
    fn a_kernel_that_is_not_installed_is_reported_by_language() {
        let missing = kernbook_runtime::Error::NotInstalled("python3".into());
        assert_eq!(start_error("python3", missing), "runtime-missing:python");
        let broken = kernbook_runtime::Error::Kernel("did not start".into());
        assert_eq!(start_error("rust", broken), "did not start");
    }

    #[test]
    fn a_missing_kernel_is_reported_by_language() {
        assert_eq!(missing_kernel("rust"), "runtime-missing:rust");
        assert_eq!(missing_kernel("python3"), "runtime-missing:python");
        assert!(missing_kernel("deno").starts_with("Deno is not installed"));
        assert!(missing_kernel("gonb").contains("gonb"));
        assert_eq!(
            missing_kernel("julia"),
            "The 'julia' kernel is not available on this machine."
        );
    }

    #[test]
    fn default_folder_is_the_choice_or_documents_kernbook() {
        let home = std::ffi::OsStr::new("/Users/me");
        assert_eq!(
            default_folder(None, home),
            PathBuf::from("/Users/me/Documents/Kernbook")
        );
        assert_eq!(
            default_folder(Some(String::new()), home),
            PathBuf::from("/Users/me/Documents/Kernbook")
        );
        let existing = std::env::temp_dir();
        assert_eq!(
            default_folder(Some(existing.to_string_lossy().into_owned()), home),
            existing
        );
        assert_eq!(
            default_folder(Some("/gone/folder".into()), home),
            PathBuf::from("/Users/me/Documents/Kernbook")
        );
    }

    #[test]
    fn starter_is_created_once_and_never_overwritten() -> std::io::Result<()> {
        let root = tempfile::tempdir()?;
        let dir = root.path().join("Kernbook");

        let (file, existed) = ensure_starter(&dir, StarterTemplate::Welcome, "fr")?;
        assert!(!existed);
        assert_eq!(std::fs::read_to_string(&file)?, STARTER_NOTEBOOK_FR);

        std::fs::write(&file, "mine")?;
        let (_, existed) = ensure_starter(&dir, StarterTemplate::Welcome, "en")?;
        assert!(existed);
        assert_eq!(std::fs::read_to_string(&file)?, "mine");

        // Another template lands next to it and leaves it alone.
        let (runbook, _) = ensure_starter(&dir, StarterTemplate::Runbook, "en")?;
        assert_eq!(runbook, dir.join("runbook.md"));
        assert_eq!(std::fs::read_to_string(&file)?, "mine");
        let parsed: StarterTemplate = serde_json::from_str("\"blank\"").unwrap_or_default();
        assert_eq!(parsed, StarterTemplate::Blank);

        let (blank_en, _) =
            ensure_starter(&root.path().join("blank-en"), StarterTemplate::Blank, "en")?;
        assert_eq!(std::fs::read_to_string(&blank_en)?, "# Untitled\n");
        let (blank_fr, _) =
            ensure_starter(&root.path().join("blank-fr"), StarterTemplate::Blank, "fr")?;
        assert_eq!(std::fs::read_to_string(&blank_fr)?, "# Sans titre\n");
        Ok(())
    }

    #[test]
    fn runbook_template_has_a_sql_cell_and_a_pinned_background_server() {
        let doc = parse_markdown_notebook("runbook.md", RUNBOOK_NOTEBOOK);
        let languages: Vec<_> = doc
            .cells
            .iter()
            .filter_map(|c| match c {
                Cell::Code { language, .. } => Some(language.as_str()),
                Cell::Markdown { .. } => None,
            })
            .collect();
        assert_eq!(languages, ["sql", "python"]);
        assert!(RUNBOOK_NOTEBOOK.contains("```python pinned background"));
    }

    #[test]
    fn starter_guide_has_a_runnable_cell_per_language() {
        let doc = parse_markdown_notebook("welcome.md", STARTER_NOTEBOOK);
        let mut languages: Vec<_> = doc
            .cells
            .iter()
            .filter_map(|cell| match cell {
                Cell::Code { language, .. } => Some(language.as_str()),
                _ => None,
            })
            .collect();
        languages.sort_unstable();
        languages.dedup();
        assert_eq!(languages, ["python", "rust", "sql"]);
    }

    #[test]
    fn french_starter_guide_has_the_same_cells_as_the_english_one() {
        let languages = |text| -> Vec<String> {
            parse_markdown_notebook("welcome.md", text)
                .cells
                .into_iter()
                .filter_map(|cell| match cell {
                    Cell::Code { language, .. } => Some(language),
                    _ => None,
                })
                .collect()
        };
        assert_eq!(languages(STARTER_NOTEBOOK_FR), languages(STARTER_NOTEBOOK));
    }

    #[test]
    fn starter_sql_cells_build_a_table_and_query_it() -> Result<(), Box<dyn std::error::Error>> {
        let doc = parse_markdown_notebook("welcome.md", STARTER_NOTEBOOK);
        let engine = SqlEngine::default();
        let mut tables = Vec::new();
        tokio::runtime::Builder::new_current_thread()
            .build()?
            .block_on(async {
                for cell in &doc.cells {
                    let Cell::Code {
                        language, source, ..
                    } = cell
                    else {
                        continue;
                    };
                    if language != "sql" {
                        continue;
                    }
                    let mut events = Vec::new();
                    engine.execute(source, |e| events.push(e)).await?;
                    tables.extend(events.into_iter().filter_map(|e| match e {
                        ExecutionEvent::Table { rows, .. } => Some(Ok(rows.len())),
                        ExecutionEvent::Error { evalue, .. } => Some(Err(evalue)),
                        _ => None,
                    }));
                }
                Ok::<_, kernbook_runtime::Error>(())
            })?;
        // Row counts of each result: the greeting, the empty CREATE, the INSERT count, then one total per item.
        assert_eq!(tables, [Ok(1), Ok(0), Ok(1), Ok(3)]);
        Ok(())
    }

    #[test]
    fn broad_folders_need_a_second_confirmation() {
        let home = std::ffi::OsStr::new("/Users/me");
        for broad in [
            "/",
            "/tmp",
            "/private/tmp",
            "/Users/me",
            "/Users/me/Downloads",
            "/Users/me/Desktop",
        ] {
            assert!(is_broad_folder(Path::new(broad), Some(home)), "{broad}");
        }
        for fine in [
            "/Users/me/Downloads/proj",
            "/Users/me/code/app",
            "/tmp/proj",
        ] {
            assert!(!is_broad_folder(Path::new(fine), Some(home)), "{fine}");
        }
    }

    #[test]
    fn variable_previews_never_carry_an_active_secret() {
        let var = |preview: &str| VariableInfo {
            name: "v".into(),
            var_type: "str".into(),
            value_preview: preview.into(),
            source: kernbook_core::VariableSource::Python,
        };
        let secret = vec![Zeroizing::new("pyval12345".to_owned())];
        let mut vars = vec![
            var("'pyval12345'"),
            var("'cHl2YWwxMjM0NQ=='"),
            var("'harmless'"),
            var(""),
            var("{'k': 'pyval1"),
        ];
        redact_previews(&mut vars, Some(&secret));
        assert_eq!(vars[0].value_preview, "'[REDACTED]'");
        // A preview cut inside the secret does not show its start.
        assert_eq!(vars[4].value_preview, "{'k': '[REDACTED]");
        vars.truncate(4);
        // Only whole Base64 quartets are matched, so a padded tail may remain; the body must not.
        assert!(
            vars[1].value_preview.contains(REDACTED) && !vars[1].value_preview.contains("cHl2YWwx")
        );
        assert_eq!(vars[2].value_preview, "'harmless'");
        assert_eq!(vars[3].value_preview, "");

        // A stored secret that cannot be read: nothing is shown, and empty previews stay empty.
        redact_previews(&mut vars, None);
        let previews: Vec<_> = vars.iter().map(|v| v.value_preview.as_str()).collect();
        assert_eq!(previews, ["[REDACTED]", "[REDACTED]", "[REDACTED]", ""]);
    }

    #[test]
    fn scope_and_extension_guards() {
        assert_eq!(secret_scope("Global", None), Ok("Global".into()));
        assert_eq!(
            secret_scope("Workspace", Some("workspace:ab")),
            Ok("workspace:ab".into())
        );
        assert!(secret_scope("Workspace", None).is_err());
        assert!(secret_scope("../etc", Some("workspace:ab")).is_err());
        assert!(is_markdown(Path::new("a/b.md")));
        assert!(!is_markdown(Path::new("a/b.ipynb")));
    }

    fn code_cell(id: &str, source: &str) -> Cell {
        Cell::Code {
            id: id.into(),
            language: "sql".into(),
            source: source.into(),
            execution_count: None,
            pin: None,
            readonly: false,
        }
    }

    #[test]
    fn cached_run_comes_back_with_its_events_and_goes_stale_when_the_code_changes()
    -> Result<(), String> {
        let events = vec![
            ExecutionEvent::Stream {
                stream: kernbook_core::StreamKind::Stdout,
                text: "hi\n".into(),
            },
            ExecutionEvent::Table {
                columns: vec!["n".into()],
                rows: vec![vec!["1".into()]],
                total_rows: 1,
                truncated: false,
            },
            ExecutionEvent::Completed { duration_ms: 7 },
        ];
        let row = cache_row(1, "select 1", &events)?;
        assert_eq!((row.status.as_str(), row.duration_ms), ("ok", 7));

        let doc = |source: &str| NotebookDocument {
            path: "/n.md".into(),
            default_kernel: "rust".into(),
            crates: Vec::new(),
            dependencies: Vec::new(),
            cells: vec![
                Cell::Markdown {
                    id: "m".into(),
                    source: "# t".into(),
                },
                code_cell("c", source),
            ],
        };
        let fresh = hydrate(&doc("select 1"), vec![row.clone()]);
        assert_eq!(fresh.len(), 1);
        assert!(!fresh[0].stale);
        assert_eq!(fresh[0].cell_id, "c");
        assert_eq!(fresh[0].events[1]["type"], "table");
        assert_eq!(fresh[0].events[1]["total_rows"], 1);
        assert!(hydrate(&doc("select 2"), vec![row.clone()])[0].stale);
        // A row pointing at a Markdown cell, or past the end, is dropped.
        let mut moved = row;
        moved.cell_index = 0;
        assert!(hydrate(&doc("select 1"), vec![moved.clone()]).is_empty());
        moved.cell_index = 5;
        assert!(hydrate(&doc("select 1"), vec![moved]).is_empty());
        Ok(())
    }

    #[test]
    fn recent_folder_shows_home_as_tilde() {
        let entry = |path: &str, home: &str| {
            recent_entry(
                RecentNotebook {
                    path: path.into(),
                    last_opened_at: 0,
                },
                home,
            )
        };
        let a = entry("/Users/me/work/a.md", "/Users/me");
        assert_eq!((a.name.as_str(), a.dir.as_str()), ("a.md", "~/work"));
        assert_eq!(entry("/Users/me/a.md", "/Users/me").dir, "~");
        assert_eq!(entry("/Users/mel/a.md", "/Users/me").dir, "/Users/mel");
        assert_eq!(entry("/tmp/a.md", "").dir, "/tmp");
    }

    #[test]
    fn save_dialog_names_gain_md_only_without_an_extension() {
        let md = |p: &str| with_md_extension(PathBuf::from(p));
        assert_eq!(md("/n/untitled"), PathBuf::from("/n/untitled.md"));
        assert_eq!(md("/n/a.md"), PathBuf::from("/n/a.md"));
        assert_eq!(md("/n/a.txt"), PathBuf::from("/n/a.txt"));
    }
}
