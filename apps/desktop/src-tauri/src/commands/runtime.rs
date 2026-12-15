//! IPC for the Rust kernel pool: prewarming it, reading its state and switching it off.

use std::sync::atomic::Ordering;

use kernbook_runtime::metrics::KernelTimingReport;
use kernbook_runtime::pool::{PoolStateDto, PrewarmRequest};
use tauri::State;

use super::{AppState, RUST_LAST_USED_KEY, kernel_search, unix_now};

/// Setting key of the "Pre-warm Rust kernel on launch" switch; on unless it says `false`.
pub const PREWARM_ENABLED_KEY: &str = "prewarm_enabled";
/// "Used recently" for the standby slot of an empty workspace: seven days.
const RECENT_SECS: i64 = 7 * 24 * 3600;

pub fn prewarm_enabled(setting: Option<&str>) -> bool {
    setting != Some("false")
}

fn used_recently(setting: Option<&str>, now: i64) -> bool {
    setting
        .and_then(|v| v.parse::<i64>().ok())
        .is_some_and(|at| now - at <= RECENT_SECS)
}

/// `rustc` and the Rust kernelspec are both there.
async fn rust_available(app: &tauri::AppHandle) -> bool {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        kernel_search(&app).spec("rust").is_some()
            && kernbook_runtime::toolpath::find_tool("rustc").is_some()
    })
    .await
    .unwrap_or(false)
}

/// Called once the first frame is painted. `notebook_languages` are the kernels of the open notebook's
/// cells; empty when none is open.
#[tauri::command]
pub async fn cmd_trigger_post_paint_prewarm(
    state: State<'_, AppState>,
    notebook_languages: Vec<String>,
) -> Result<(), String> {
    let last_used = state.db.get_setting(RUST_LAST_USED_KEY).await?;
    let req = PrewarmRequest {
        notebook_languages,
        trusted: state.trusted.load(Ordering::Relaxed),
        rust_available: rust_available(&state.app).await,
        rust_recently_used: used_recently(last_used.as_deref(), unix_now()),
    };
    state.pool.prewarm(req).await;
    Ok(())
}

#[tauri::command]
pub fn cmd_get_pool_state(state: State<'_, AppState>) -> PoolStateDto {
    state.pool.state()
}

#[tauri::command]
pub async fn cmd_set_prewarm_preference(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<(), String> {
    state
        .db
        .set_setting(PREWARM_ENABLED_KEY, &enabled.to_string())
        .await?;
    state.pool.set_prewarm_enabled(enabled).await;
    Ok(())
}

#[tauri::command]
pub fn cmd_get_kernel_timing(state: State<'_, AppState>) -> Option<KernelTimingReport> {
    state.pool.state().timing
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prewarming_is_on_unless_the_setting_says_false() {
        assert!(prewarm_enabled(None));
        assert!(prewarm_enabled(Some("true")));
        assert!(!prewarm_enabled(Some("false")));
    }

    #[test]
    fn rust_was_used_recently_within_seven_days() {
        let now = 1_000_000_000;
        assert!(used_recently(Some(&(now - RECENT_SECS).to_string()), now));
        assert!(!used_recently(
            Some(&(now - RECENT_SECS - 1).to_string()),
            now
        ));
        assert!(!used_recently(Some("garbage"), now));
        assert!(!used_recently(None, now));
    }
}
