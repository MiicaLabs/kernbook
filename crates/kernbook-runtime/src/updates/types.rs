//! Wire type of the update check.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UpdateStatus {
    UpToDate,
    UpdateAvailable,
    /// Offline, rate-limited or unreadable answer: always silent in the UI.
    Unavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub status: UpdateStatus,
    pub current_version: String,
    pub latest_version: Option<String>,
    /// Always under `https://github.com/MiicaLabs/kernbook/releases/`.
    pub release_url: Option<String>,
    pub published_at: Option<String>,
}
