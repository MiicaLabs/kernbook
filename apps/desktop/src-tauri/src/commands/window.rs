//! IPC for the native window chrome.

use serde::Deserialize;
use tauri::{Theme, WebviewWindow};

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    System,
    Light,
    Dark,
}

impl ThemeMode {
    /// `None` hands the window back to the operating system's appearance.
    fn theme(self) -> Option<Theme> {
        match self {
            Self::System => None,
            Self::Light => Some(Theme::Light),
            Self::Dark => Some(Theme::Dark),
        }
    }
}

#[tauri::command]
pub async fn cmd_set_window_theme(
    window: tauri::WebviewWindow,
    mode: ThemeMode,
) -> Result<(), String> {
    window.set_theme(mode.theme()).map_err(|e| e.to_string())
}

/// Shows the window, which starts hidden so the OS never paints it blank; the frontend calls this on its first frame.
#[tauri::command]
pub fn cmd_reveal_window(window: WebviewWindow) {
    reveal(&window);
}

/// Shows and focuses the window unless it is already visible: the startup failsafe calls it too.
pub fn reveal(window: &WebviewWindow) {
    if window.is_visible().unwrap_or(false) {
        return;
    }
    if let Err(e) = window.show().and_then(|()| window.set_focus()) {
        tracing::warn!("could not show the main window: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn modes_map_to_native_themes_and_system_follows_the_os() {
        assert_eq!(ThemeMode::System.theme(), None);
        assert_eq!(ThemeMode::Light.theme(), Some(Theme::Light));
        assert_eq!(ThemeMode::Dark.theme(), Some(Theme::Dark));
        let parsed: ThemeMode = serde_json::from_str("\"system\"").unwrap_or(ThemeMode::Dark);
        assert_eq!(parsed, ThemeMode::System);
        assert!(serde_json::from_str::<ThemeMode>("\"sepia\"").is_err());
    }
}
