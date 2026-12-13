mod auth;
mod commands;
mod watcher;

use commands::AppState;
use kernbook_runtime::sql::SqlEngine;
use kernbook_storage::db::DbWriter;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;
use tauri::Manager;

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
        let title = format!("Quit {}", app.package_info().name);
        app_menu.append(&MenuItem::with_id(app, "quit", title, true, Some("Cmd+Q"))?)?;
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
    tauri::Builder::default()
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
            let state = AppState {
                db,
                app: app.handle().clone(),
                watcher: Mutex::new(None),
                workspace_dir: Mutex::new(None),
                sql: SqlEngine::default(),
                active_session: tokio::sync::Mutex::new(None),
                trusted: AtomicBool::new(false),
                setup_cancel: Mutex::new(None),
                crates: Mutex::new(Vec::new()),
                loaded_deps: Mutex::new(Vec::new()),
                kernel_has_secrets: AtomicBool::new(false),
                kernel_secret_values: Mutex::new(Vec::new()),
            };
            if let Some(dir) = workspace_dir {
                tauri::async_runtime::block_on(state.set_workspace(dir));
            }
            app.manage(state);
            #[cfg(target_os = "macos")]
            replace_quit_item(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::cmd_run_doctor,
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
            commands::cmd_clean_cargo_cache,
            commands::cmd_list_secrets,
            commands::cmd_save_secret,
            commands::cmd_reveal_secret,
            commands::cmd_delete_secret,
            commands::cmd_export_doctor_report,
            commands::cmd_execute_cell,
            commands::cmd_start_kernel,
            commands::cmd_sync_crates,
            commands::cmd_restart_kernel,
            commands::cmd_list_variables,
            commands::cmd_reset_sql,
            commands::cmd_stop_kernel,
            commands::cmd_interrupt_kernel,
            commands::cmd_trust_workspace,
            commands::cmd_create_starter_workspace,
            commands::cmd_starter_exists,
            commands::cmd_get_preferences,
            commands::cmd_set_preferences,
            commands::cmd_auto_configure,
            commands::cmd_cancel_auto_configure,
        ])
        .build(tauri::generate_context!())
        .expect("error while building kernbook")
        .run(|app, event| {
            // Kernels are child processes: stop them so quitting leaves none behind.
            if let tauri::RunEvent::Exit = event {
                let state = app.state::<AppState>();
                tauri::async_runtime::block_on(commands::stop_active_session(&state));
            }
        });
}
