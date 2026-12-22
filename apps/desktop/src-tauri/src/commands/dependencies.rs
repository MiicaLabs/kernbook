//! IPC for the open notebook's packages: Rust crates, Python packages, JavaScript/TypeScript packages and
//! Go modules. Installs run in the background, never in Restricted Mode, and report through the
//! `dependency-status-changed` event.

use std::sync::Arc;
use std::sync::atomic::Ordering;

use kernbook_core::{CrateDependency, Dependency, DependencyLanguage};
use kernbook_runtime::packages::{
    self, Ecosystem, EcosystemStatus, InstallContext, InstallState, JsManager,
};
use serde::Serialize;
use tauri::{Emitter, Manager, State};
use tokio::sync::Notify;

use super::{AppState, app_data_dir};

/// Event carrying a [`StatusEvent`] each time an ecosystem's install state changes.
pub const DEPENDENCY_STATUS_CHANGED: &str = "dependency-status-changed";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StatusEvent {
    notebook_path: String,
    statuses: Vec<EcosystemStatus>,
}

/// What a sync returns: whether the Rust kernel must restart, and where each ecosystem stands.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncOutcome {
    pub restart_required: bool,
    pub statuses: Vec<EcosystemStatus>,
}

fn wants(deps: &[Dependency], eco: Ecosystem) -> bool {
    deps.iter().any(|d| Ecosystem::of(d.language) == eco)
}

/// The state every ecosystem starts in: idle, or ready for Rust, which needs no install.
fn base_statuses(deps: &[Dependency], state: InstallState) -> Vec<EcosystemStatus> {
    Ecosystem::ALL
        .into_iter()
        .map(|eco| {
            let state = match (wants(deps, eco), eco) {
                (false, _) => InstallState::Idle,
                (true, Ecosystem::Rust) => InstallState::Ready,
                (true, _) => state,
            };
            EcosystemStatus::new(eco, state)
        })
        .collect()
}

fn publish(state: &AppState, notebook: &str, statuses: Vec<EcosystemStatus>) {
    state
        .packages
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .statuses = statuses.clone();
    let event = StatusEvent {
        notebook_path: notebook.to_owned(),
        statuses,
    };
    if let Err(e) = state.app.emit(DEPENDENCY_STATUS_CHANGED, event) {
        tracing::warn!("could not report the package status: {e}");
    }
}

fn set_status(state: &AppState, notebook: &str, status: EcosystemStatus) {
    let mut statuses = state
        .packages
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .statuses
        .clone();
    match statuses
        .iter_mut()
        .find(|s| s.ecosystem == status.ecosystem)
    {
        Some(slot) => *slot = status,
        None => statuses.push(status),
    }
    publish(state, notebook, statuses);
}

/// The environment a kernel of `kernel` starts with for the open notebook's packages.
pub(super) fn kernel_package_env(state: &AppState, kernel: &str) -> Vec<(String, String)> {
    let key = if kernel.starts_with("python") {
        "PYTHONPATH"
    } else if kernel == kernbook_runtime::deno::KERNEL {
        packages::JS_DIR_ENV
    } else if kernel == kernbook_runtime::go::KERNEL {
        "GOMODCACHE"
    } else {
        return Vec::new();
    };
    state
        .packages
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .env
        .iter()
        .filter(|(k, _)| k == key)
        .cloned()
        .collect()
}

/// The open notebook's dependencies and package environment, for a background task of `notebook`.
pub(super) fn task_packages(
    state: &AppState,
    notebook: &str,
) -> (Vec<Dependency>, Vec<(String, String)>) {
    let packages = state.packages.lock().unwrap_or_else(|e| e.into_inner());
    if packages.notebook == notebook {
        (packages.dependencies.clone(), packages.env.clone())
    } else {
        (Vec::new(), Vec::new())
    }
}

/// Stops the install in flight, if any, and invalidates what it would still report.
pub(super) fn stop_installs(state: &AppState) {
    state.package_epoch.fetch_add(1, Ordering::SeqCst);
    if let Some(cancel) = state
        .package_cancel
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
    {
        cancel.notify_one();
    }
    let (notebook, deps) = {
        let packages = state.packages.lock().unwrap_or_else(|e| e.into_inner());
        (packages.notebook.clone(), packages.dependencies.clone())
    };
    publish(state, &notebook, base_statuses(&deps, InstallState::Idle));
}

/// Forgets the open notebook's packages: its installs stop and nothing carries over to the next notebook.
pub(super) fn clear(state: &AppState) {
    stop_installs(state);
    *state.packages.lock().unwrap_or_else(|e| e.into_inner()) = super::PackageState::default();
    *state.crates.lock().unwrap_or_else(|e| e.into_inner()) = Vec::new();
}

fn finished(
    ecosystem: Ecosystem,
    outcome: Result<Vec<String>, (String, Vec<String>)>,
) -> EcosystemStatus {
    match outcome {
        Ok(log) => EcosystemStatus {
            log,
            ..EcosystemStatus::new(ecosystem, InstallState::Ready)
        },
        Err((message, log)) => EcosystemStatus {
            message: Some(message),
            log,
            ..EcosystemStatus::new(ecosystem, InstallState::Error)
        },
    }
}

struct Job {
    epoch: u64,
    cancel: Arc<Notify>,
    notebook: String,
    deps: Vec<Dependency>,
    manager: JsManager,
    force: bool,
}

/// Installs each ecosystem in turn, reporting as it goes, until done or superseded.
async fn run_installs(app: tauri::AppHandle, job: Job) {
    let state = app.state::<AppState>();
    let Some(app_dir) = app_data_dir(&app) else {
        return;
    };
    let bin = kernbook_runtime::toolpath::sidecar_dir();
    let ctx = InstallContext {
        app: &app_dir,
        bin: &bin,
        notebook: &job.notebook,
        manager: job.manager,
    };
    for eco in [Ecosystem::Python, Ecosystem::Js, Ecosystem::Go] {
        let outcome = packages::install(&ctx, eco, &job.deps, job.force, &job.cancel).await;
        if state.package_epoch.load(Ordering::SeqCst) != job.epoch {
            return;
        }
        if wants(&job.deps, eco) {
            set_status(&state, &job.notebook, finished(eco, outcome));
        }
    }
}

/// Makes `dependencies` the open notebook's packages. Rust crates load into the running Rust kernel;
/// the other ecosystems install in the background, and only in a trusted workspace.
/// `force` reinstalls even when the manifest is unchanged (the Retry button).
#[tauri::command]
pub async fn cmd_sync_dependencies(
    state: State<'_, AppState>,
    notebook_path: String,
    dependencies: Vec<Dependency>,
    js_package_manager: String,
    force: bool,
) -> Result<SyncOutcome, String> {
    dependencies.iter().try_for_each(Dependency::validate)?;
    let manager = JsManager::parse(&js_package_manager)
        .ok_or_else(|| format!("unknown package manager: {js_package_manager}"))?;
    let crates = dependencies
        .iter()
        .filter(|d| d.language == DependencyLanguage::Rust)
        .map(Dependency::to_crate)
        .collect::<Result<Vec<CrateDependency>, _>>()?;
    // Rust first: a crate the kernel refuses leaves everything as it was.
    let restart_required = super::apply_crates(&state, crates).await?;

    stop_installs(&state);
    let epoch = state.package_epoch.load(Ordering::SeqCst);
    let trusted = state.trusted.load(Ordering::Relaxed);
    let env = app_data_dir(&state.app)
        .map(|dir| packages::environment(&dir, &notebook_path, &dependencies))
        .unwrap_or_default();
    let statuses = base_statuses(
        &dependencies,
        if trusted {
            InstallState::Installing
        } else {
            InstallState::Idle
        },
    );
    {
        let mut packages = state.packages.lock().unwrap_or_else(|e| e.into_inner());
        packages.notebook = notebook_path.clone();
        packages.dependencies = dependencies.clone();
        packages.env = env;
    }
    publish(&state, &notebook_path, statuses.clone());
    // Restricted Mode: the list is kept and shown, but nothing is downloaded or run.
    if trusted
        && dependencies
            .iter()
            .any(|d| d.language != DependencyLanguage::Rust)
    {
        let cancel = Arc::new(Notify::new());
        *state
            .package_cancel
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(cancel.clone());
        tauri::async_runtime::spawn(run_installs(
            state.app.clone(),
            Job {
                epoch,
                cancel,
                notebook: notebook_path,
                deps: dependencies,
                manager,
                force,
            },
        ));
    } else if trusted {
        // Nothing to install, but folders of packages the notebook no longer lists must go.
        if let Some(dir) = app_data_dir(&state.app) {
            let bin = kernbook_runtime::toolpath::sidecar_dir();
            let ctx = InstallContext {
                app: &dir,
                bin: &bin,
                notebook: &notebook_path,
                manager,
            };
            let cancel = Notify::new();
            for eco in [Ecosystem::Python, Ecosystem::Js, Ecosystem::Go] {
                let _ = packages::install(&ctx, eco, &[], false, &cancel).await;
            }
        }
        let statuses = base_statuses(&dependencies, InstallState::Idle);
        return Ok(SyncOutcome {
            restart_required,
            statuses,
        });
    }
    Ok(SyncOutcome {
        restart_required,
        statuses,
    })
}

#[tauri::command]
pub fn cmd_get_dependency_status(state: State<'_, AppState>) -> Vec<EcosystemStatus> {
    state
        .packages
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .statuses
        .clone()
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    fn dep(language: DependencyLanguage, name: &str) -> Dependency {
        Dependency {
            language,
            name: name.into(),
            version: String::new(),
            features: Vec::new(),
            default_features: true,
            extras: Vec::new(),
            registry: None,
            module: None,
        }
    }

    fn state_of(statuses: &[EcosystemStatus], eco: Ecosystem) -> InstallState {
        statuses
            .iter()
            .find(|s| s.ecosystem == eco.as_str())
            .map(|s| s.state)
            .unwrap()
    }

    #[test]
    fn only_ecosystems_with_packages_leave_idle() {
        let deps = [
            dep(DependencyLanguage::Python, "requests"),
            dep(DependencyLanguage::Rust, "serde"),
        ];
        let statuses = base_statuses(&deps, InstallState::Installing);
        assert_eq!(
            state_of(&statuses, Ecosystem::Python),
            InstallState::Installing
        );
        // Rust needs no install, so it is ready at once.
        assert_eq!(state_of(&statuses, Ecosystem::Rust), InstallState::Ready);
        assert_eq!(state_of(&statuses, Ecosystem::Js), InstallState::Idle);
        assert_eq!(state_of(&statuses, Ecosystem::Go), InstallState::Idle);
    }

    #[test]
    fn restricted_mode_keeps_everything_idle() {
        let deps = [dep(DependencyLanguage::Js, "zod")];
        let statuses = base_statuses(&deps, InstallState::Idle);
        assert!(statuses.iter().all(|s| s.state == InstallState::Idle));
    }

    #[test]
    fn a_failed_install_reports_its_message_and_log() {
        let status = finished(
            Ecosystem::Go,
            Err(("go get failed".into(), vec!["no such host".into()])),
        );
        assert_eq!(status.state, InstallState::Error);
        assert_eq!(status.message.as_deref(), Some("go get failed"));
        assert_eq!(status.log, ["no such host"]);
        let ok = finished(Ecosystem::Go, Ok(vec!["done".into()]));
        assert_eq!(ok.state, InstallState::Ready);
        assert!(ok.message.is_none());
    }
}
