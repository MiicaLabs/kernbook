//! IPC for EvCxR's shared compile cache.

use kernbook_runtime::cache::{self, CacheStatus};
use kernbook_runtime::evcxr_config::shared_cache_dir;
use tauri::State;

use super::AppState;

/// Size of the cache every EvCxR kernel of this user shares (`~/Library/Caches/evcxr` on macOS).
#[tauri::command]
pub async fn cmd_get_rust_cache_status() -> Result<CacheStatus, String> {
    let Some(dir) = shared_cache_dir() else {
        return Ok(CacheStatus {
            bytes: 0,
            exists: false,
        });
    };
    tokio::task::spawn_blocking(move || cache::status(&dir))
        .await
        .map_err(|e| e.to_string())
}

/// Empties the shared cache and returns the bytes freed. Refused while a Rust cell runs or the warm
/// kernel starts; an idle warm kernel is stopped first. A kernel already handed to a notebook is left running.
#[tauri::command]
pub async fn cmd_clear_rust_cache(state: State<'_, AppState>) -> Result<u64, String> {
    let Some(dir) = shared_cache_dir() else {
        return Ok(0);
    };
    state
        .pool
        .purge_cache(move || cache::purge(&dir).map_err(|e| e.to_string()))
        .await
}
