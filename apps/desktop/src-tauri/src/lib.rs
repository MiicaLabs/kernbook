mod auth;
mod commands;
mod watcher;

use commands::AppState;
use commands::runtime::{PREWARM_ENABLED_KEY, prewarm_enabled};
use kernbook_runtime::background::BackgroundTaskActor;
use kernbook_runtime::clock::SystemClock;
use kernbook_runtime::pool::{KernelPool, SHUTDOWN_GRACE};
use kernbook_runtime::spawner::JupyterSpawner;
use kernbook_runtime::sql::SqlEngine;
use kernbook_storage::db::DbWriter;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{Emitter, Manager};

/// Event carrying the pool's `PoolStateDto` on every change.
const POOL_STATE_CHANGED: &str = "pool-state-changed";
/// Upper bound for stopping kernels at exit: the pool's grace period plus the time to kill what is left.
const EXIT_BUDGET: Duration = Duration::from_millis(2500);
/// The main window starts hidden; if the frontend has not shown it by then, Rust does, so it never stays invisible.
const REVEAL_FAILSAFE: Duration = Duration::from_millis(3500);

/// Swaps the native Quit item for one that closes the main window, so ⌘Q reaches the close handler
/// of the frontend, which always asks before quitting.
#[cfg(target_os = "macos")]
fn replace_quit_item(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, MenuItemKind};

    let menu = Menu::default(app.handle())?;
    // The first submenu is the application menu; its last item is Quit.
    if let Some(MenuItemKind::Submenu(app_menu)) = menu.items()?.into_iter().next()
        && let Some(quit) = app_menu.items()?.pop()
    {
        app_menu.remove(&quit)?;
        app_menu.append(&MenuItem::with_id(
            app,
            "quit",
            "Quit Kernbook",
            true,
            Some("Cmd+Q"),
        )?)?;
    }
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        if event.id() == "quit"
            && let Some(window) = app.get_webview_window("main")
            && let Err(e) = window.close()
        {
            tracing::warn!("could not close the main window: {e}");
        }
    });
    Ok(())
}

#[allow(clippy::expect_used)] // startup failure has no caller to report to
pub fn run() {
    tracing_subscriber::fmt::init();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let db = DbWriter::open(data_dir.join("kernbook.db"))?;
            // Back to the last folder when it still exists. $HOME is never opened on its own: without one, the app starts on Welcome.
            let workspace_dir =
                tauri::async_runtime::block_on(db.get_setting("last_workspace_dir"))
                    .ok()
                    .flatten()
                    .map(PathBuf::from)
                    .filter(|dir| dir.is_dir());
            let prewarm = tauri::async_runtime::block_on(db.get_setting(PREWARM_ENABLED_KEY))
                .ok()
                .flatten();
            let pool = tauri::async_runtime::block_on(async {
                KernelPool::new(
                    JupyterSpawner::new(Some(data_dir.join("kernels"))),
                    Arc::new(SystemClock),
                    prewarm_enabled(prewarm.as_deref()),
                )
            });
            let mut pool_changes = pool.subscribe();
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                while pool_changes.changed().await.is_ok() {
                    let state = pool_changes.borrow_and_update().clone();
                    if let Err(e) = handle.emit(POOL_STATE_CHANGED, state) {
                        tracing::warn!("could not report the kernel pool state: {e}");
                    }
                }
            });
            let state = AppState {
                db,
                pool,
                app: app.handle().clone(),
                watcher: Mutex::new(None),
                tree_watcher: Mutex::new(None),
                workspace_dir: Mutex::new(None),
                sql: SqlEngine::default(),
                active_session: tokio::sync::Mutex::new(None),
                trusted: AtomicBool::new(false),
                setup_cancel: Mutex::new(None),
                crates: Mutex::new(Vec::new()),
                loaded_deps: Mutex::new(Vec::new()),
                kernel_has_secrets: AtomicBool::new(false),
                kernel_secret_values: Mutex::new(Vec::new()),
                packages: Mutex::new(commands::PackageState::default()),
                package_epoch: std::sync::atomic::AtomicU64::new(0),
                package_cancel: Mutex::new(None),
            };
            if let Some(dir) = workspace_dir {
                tauri::async_runtime::block_on(state.set_workspace(dir));
            }
            app.manage(BackgroundTaskActor::system(Arc::new(SystemClock), false));
            app.manage(kernbook_runtime::git::DeviceFlowRegistry::default());
            app.manage(state);
            exit_on_sigterm(app.handle());
            if let Some(window) = app.get_webview_window("main") {
                std::thread::spawn(move || {
                    std::thread::sleep(REVEAL_FAILSAFE);
                    commands::window::reveal(&window);
                });
            }
            #[cfg(target_os = "macos")]
            replace_quit_item(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::cmd_run_doctor,
            commands::cmd_open_external_url,
            commands::workspace::cmd_list_workspace_tree,
            commands::workspace::cmd_create_workspace_entry,
            commands::workspace::cmd_rename_workspace_entry,
            commands::workspace::cmd_rename_notebook,
            commands::workspace::cmd_move_workspace_entry,
            commands::workspace::cmd_delete_workspace_entry,
            commands::background::cmd_start_background_task,
            commands::background::cmd_stop_background_task,
            commands::background::cmd_restart_background_task,
            commands::background::cmd_list_background_tasks,
            commands::cmd_discover_kernels,
            commands::cmd_list_workspace_files,
            commands::cmd_load_notebook,
            commands::cmd_save_notebook,
            commands::cmd_set_workspace_dir,
            commands::cmd_open_workspace_folder,
            commands::cmd_list_recent_notebooks,
            commands::cmd_list_recent_workspaces,
            commands::cmd_open_workspace,
            commands::cmd_remove_recent_workspace,
            commands::cmd_get_onboarding_completed,
            commands::cmd_set_onboarding_completed,
            commands::cmd_get_default_folder,
            commands::cmd_set_default_folder,
            commands::cmd_remove_recent_notebook,
            commands::cmd_clear_cell_output,
            commands::cmd_restore_session,
            commands::cmd_forget_notebook,
            commands::cmd_get_runtime_status,
            commands::cmd_list_secrets,
            commands::cmd_save_secret,
            commands::cmd_reveal_secret,
            commands::cmd_delete_secret,
            commands::cmd_export_doctor_report,
            commands::cmd_execute_cell,
            commands::cmd_start_kernel,
            commands::dependencies::cmd_sync_dependencies,
            commands::dependencies::cmd_get_dependency_status,
            commands::revisions::cmd_list_revisions,
            commands::revisions::cmd_get_revision,
            commands::revisions::cmd_rename_revision,
            commands::revisions::cmd_restore_revision,
            commands::cmd_restart_kernel,
            commands::cmd_list_variables,
            commands::cmd_reset_sql,
            commands::cmd_stop_kernel,
            commands::cmd_interrupt_kernel,
            commands::cmd_trust_workspace,
            commands::cmd_create_starter_workspace,
            commands::cmd_starter_exists,
            commands::cmd_get_user_preferences,
            commands::cmd_set_user_preferences,
            commands::git::cmd_git_status,
            commands::git::cmd_git_log,
            commands::git::cmd_git_branches,
            commands::git::cmd_git_switch_branch,
            commands::git::cmd_git_init,
            commands::git::cmd_git_commit,
            commands::git::cmd_git_pull,
            commands::git::cmd_git_push,
            commands::git::cmd_git_abort_sync,
            commands::git::cmd_github_auth_status,
            commands::git::cmd_github_device_flow_start,
            commands::git::cmd_github_device_flow_poll,
            commands::git::cmd_github_device_flow_cancel,
            commands::git::cmd_github_auth_disconnect,
            commands::manifest::cmd_read_workspace_manifest,
            commands::manifest::cmd_write_workspace_manifest,
            commands::updates::cmd_get_cache_stats,
            commands::updates::cmd_clear_output_cache,
            commands::updates::cmd_list_trusted_workspaces,
            commands::updates::cmd_revoke_trusted_workspace,
            commands::updates::cmd_check_for_updates,
            commands::cmd_get_preferences,
            commands::cmd_set_preferences,
            commands::cmd_auto_configure,
            commands::cmd_cancel_auto_configure,
            commands::runtime::cmd_trigger_post_paint_prewarm,
            commands::runtime::cmd_get_pool_state,
            commands::runtime::cmd_set_prewarm_preference,
            commands::runtime::cmd_get_kernel_timing,
            commands::cache::cmd_get_rust_cache_status,
            commands::cache::cmd_clear_rust_cache,
            commands::window::cmd_set_window_theme,
            commands::window::cmd_reveal_window,
        ])
        .build(tauri::generate_context!())
        .expect("error while building kernbook");
    // `run_return` hands the exit code back, so the cleanup in `RunEvent::Exit` has finished before the process ends.
    let code = app.run_return(|app, event| {
        // Closing a window only reaches `Exit` when it was the last one; ExitRequested is not prevented.
        if let tauri::RunEvent::Exit = event {
            stop_kernels(app);
        }
    });
    std::process::exit(code);
}

/// Stops every kernel (the active one, the warm one, the attached ones): each gets two seconds to exit,
/// then its process group is killed, so quitting leaves no `evcxr_jupyter` behind.
fn stop_kernels(app: &tauri::AppHandle) {
    let state = app.state::<AppState>();
    let background = app.state::<BackgroundTaskActor>();
    // An in-flight GitHub sign-in must not outlive the app.
    app.state::<kernbook_runtime::git::DeviceFlowRegistry>()
        .cancel_all();
    let finished = block_within(EXIT_BUDGET, async {
        tokio::join!(
            commands::stop_active_session(&state),
            state.pool.shutdown(SHUTDOWN_GRACE),
            background.shutdown_all(EXIT_BUDGET)
        )
    });
    if !finished {
        tracing::warn!("kernels were still stopping at exit");
    }
}

/// Blocks the calling thread until `work` is done or `budget` has passed; false when the budget ran out.
/// The timeout is created inside the async block: Tokio timers need a runtime, which `block_on` only
/// provides once it is running the future.
fn block_within<F: std::future::Future>(budget: Duration, work: F) -> bool {
    tauri::async_runtime::block_on(async { tokio::time::timeout(budget, work).await.is_ok() })
}

/// A plain `kill` (SIGTERM) leaves through the normal exit path, so the kernels are stopped too.
fn exit_on_sigterm(app: &tauri::AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut term) => {
                term.recv().await;
                app.exit(0);
            }
            Err(e) => tracing::warn!("could not listen for SIGTERM: {e}"),
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A plain thread, as in the exit handler: no Tokio context until `block_on` runs.
    #[test]
    fn the_exit_budget_works_outside_a_runtime_and_gives_up_on_a_hang() {
        assert!(block_within(Duration::from_secs(1), async {}));
        assert!(!block_within(
            Duration::from_millis(50),
            std::future::pending::<()>()
        ));
    }
}
