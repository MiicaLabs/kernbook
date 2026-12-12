mod commands;

use commands::AppState;
use kernbook_storage::db::DbWriter;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;
use tauri::Manager;

#[allow(clippy::expect_used)] // startup failure has no caller to report to
pub fn run() {
    tracing_subscriber::fmt::init();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let db = DbWriter::open(data_dir.join("kernbook.db"))?;
            // Back to the last folder when it still exists, else the home folder.
            let workspace_dir =
                tauri::async_runtime::block_on(db.get_setting("last_workspace_dir"))
                    .ok()
                    .flatten()
                    .map(PathBuf::from)
                    .filter(|dir| dir.is_dir())
                    .or_else(|| std::env::var_os("HOME").map(PathBuf::from))
                    .unwrap_or_default();
            app.manage(AppState {
                db,
                workspace_dir: Mutex::new(workspace_dir),
                active_session: tokio::sync::Mutex::new(None),
                trusted: AtomicBool::new(true),
                setup_cancel: Mutex::new(None),
                crates: Mutex::new(Vec::new()),
                loaded_deps: Mutex::new(Vec::new()),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::cmd_run_doctor,
            commands::cmd_discover_kernels,
            commands::cmd_list_workspace_files,
            commands::cmd_load_notebook,
            commands::cmd_save_notebook,
            commands::cmd_set_workspace_dir,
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
            commands::cmd_stop_kernel,
            commands::cmd_interrupt_kernel,
            commands::cmd_trust_workspace,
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
