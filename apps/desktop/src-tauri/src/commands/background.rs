//! IPC for background tasks: servers, watchers and consumers that run as their own processes.
//! The actor is managed Tauri state (`app.manage(BackgroundTaskActor::system(..))`).

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use kernbook_core::{CrateDependency, Dependency};
use kernbook_runtime::background::{
    BackgroundTaskActor, BackgroundTaskEvent, BackgroundTaskInfo, Language, TaskKey, TaskSpec,
};
use tauri::State;
use tauri::ipc::Channel;

use super::{AppState, dependencies::task_packages, kernel_secrets};

/// Cells run in the workspace folder, or next to their notebook when none is open.
fn working_dir(state: &AppState, notebook_path: &str) -> PathBuf {
    state.workspace().unwrap_or_else(|| {
        std::path::Path::new(notebook_path)
            .parent()
            .map(PathBuf::from)
            .unwrap_or_default()
    })
}

/// The crates come from the webview and end up in a manifest, so each is validated first.
fn task_spec(
    language: Language,
    code: String,
    crates: Vec<CrateDependency>,
    (dependencies, package_env): (Vec<Dependency>, Vec<(String, String)>),
    workspace: PathBuf,
    envs: Vec<(String, String)>,
) -> Result<TaskSpec, String> {
    crates.iter().try_for_each(CrateDependency::validate)?;
    dependencies.iter().try_for_each(Dependency::validate)?;
    Ok(TaskSpec {
        language,
        code,
        crates,
        dependencies,
        workspace,
        envs,
        package_env,
    })
}

/// Everything start and restart share: the trust check, the Keychain secrets and the spec.
async fn prepare(
    state: &AppState,
    actor: &BackgroundTaskActor,
    notebook_path: &str,
    language: Language,
    code: String,
    crates: Vec<CrateDependency>,
) -> Result<TaskSpec, String> {
    let trusted = state.trusted.load(Ordering::Relaxed);
    actor.set_trusted(trusted);
    if !trusted {
        return Err("restricted".into());
    }
    // Secrets reach the process through its environment only.
    let envs = kernel_secrets(state)
        .await
        .into_iter()
        .map(|s| (s.key, s.value.as_str().to_owned()))
        .collect();
    task_spec(
        language,
        code,
        crates,
        task_packages(state, notebook_path),
        working_dir(state, notebook_path),
        envs,
    )
}

fn sink(on_event: Channel<BackgroundTaskEvent>) -> kernbook_runtime::background::Sink {
    // A closed channel means the webview went away; the task keeps running until stopped.
    Arc::new(move |event| on_event.send(event).unwrap_or_default())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn cmd_start_background_task(
    state: State<'_, AppState>,
    background: State<'_, BackgroundTaskActor>,
    notebook_path: String,
    cell_id: String,
    language: Language,
    code: String,
    crates: Vec<CrateDependency>,
    on_event: Channel<BackgroundTaskEvent>,
) -> Result<(), String> {
    let spec = prepare(&state, &background, &notebook_path, language, code, crates).await?;
    let key = TaskKey {
        notebook_path,
        cell_id,
    };
    background
        .start(key, spec, sink(on_event))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn cmd_stop_background_task(
    background: State<'_, BackgroundTaskActor>,
    notebook_path: String,
    cell_id: String,
) -> Result<(), String> {
    background
        .stop(&TaskKey {
            notebook_path,
            cell_id,
        })
        .await;
    Ok(())
}

/// Stops the task, waits until its port is free, then starts it with `code`.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn cmd_restart_background_task(
    state: State<'_, AppState>,
    background: State<'_, BackgroundTaskActor>,
    notebook_path: String,
    cell_id: String,
    language: Language,
    code: String,
    crates: Vec<CrateDependency>,
    on_event: Channel<BackgroundTaskEvent>,
) -> Result<(), String> {
    let spec = prepare(&state, &background, &notebook_path, language, code, crates).await?;
    let key = TaskKey {
        notebook_path,
        cell_id,
    };
    background
        .restart(key, spec, sink(on_event))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cmd_list_background_tasks(
    background: State<'_, BackgroundTaskActor>,
) -> Vec<BackgroundTaskInfo> {
    background.list()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn krate(name: &str, version: &str) -> CrateDependency {
        CrateDependency {
            name: name.into(),
            version: version.into(),
            features: Vec::new(),
        }
    }

    #[test]
    fn crates_that_could_break_the_manifest_are_refused() {
        let spec = |c| {
            task_spec(
                Language::Rust,
                String::new(),
                c,
                (Vec::new(), Vec::new()),
                PathBuf::new(),
                Vec::new(),
            )
        };
        assert!(spec(vec![krate("serde", "1")]).is_ok());
        assert!(spec(vec![krate("serde\n[bin]", "1")]).is_err());
        assert!(spec(vec![krate("serde", "1\"; evil")]).is_err());
    }

    #[test]
    #[allow(clippy::unwrap_used)]
    fn notebook_dependencies_that_could_break_a_command_are_refused() {
        let go = |name: &str| Dependency {
            language: kernbook_core::DependencyLanguage::Go,
            name: name.into(),
            version: "v1.0.0".into(),
            features: Vec::new(),
            default_features: true,
            extras: Vec::new(),
            registry: None,
            module: None,
        };
        let spec = |d| {
            task_spec(
                Language::Go,
                String::new(),
                Vec::new(),
                (vec![d], vec![("GOMODCACHE".into(), "/m".into())]),
                PathBuf::new(),
                Vec::new(),
            )
        };
        let ok = spec(go("github.com/google/uuid")).unwrap();
        assert_eq!(ok.package_env, [("GOMODCACHE".to_owned(), "/m".to_owned())]);
        assert!(spec(go("x; rm -rf /")).is_err());
    }
}
