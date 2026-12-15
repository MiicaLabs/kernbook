//! The Deno kernel (`deno jupyter`) behind TypeScript and JavaScript cells, and its Doctor check.

use kernbook_core::{CheckSeverity, DoctorCheck};

/// Kernel name the pool and `ensure_session` use for `ts` and `js` cells.
pub const KERNEL: &str = "deno";

/// The kernelspec that launches `deno jupyter --kernel --conn {connection_file}`; `None` when Deno is missing.
/// Carries `env` (`DENO_DIR`) and `interrupt_mode: "message"`.
pub fn kernelspec() -> Option<serde_json::Value> {
    None
}

/// The `deno_runtime` Doctor check.
pub async fn check() -> DoctorCheck {
    DoctorCheck {
        id: "deno_runtime".into(),
        title: "Deno".into(),
        detail: String::new(),
        badge: "Missing".into(),
        severity: CheckSeverity::Warning,
        language: Some("typescript".into()),
        requires: None,
        remediation_cmd: None,
        fix_steps: vec![],
    }
}
