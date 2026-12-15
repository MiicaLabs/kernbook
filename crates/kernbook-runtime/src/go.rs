//! The Go kernel (`gonb`) and the Go toolchain, with their Doctor checks.

use kernbook_core::DoctorCheck;

/// Kernel name the pool and `ensure_session` use for `go` cells.
pub const KERNEL: &str = "gonb";

/// The kernelspec that launches `gonb --kernel {connection_file}`; `None` when `gonb` is missing.
/// Carries `interrupt_mode: "message"`.
pub fn kernelspec() -> Option<serde_json::Value> {
    None
}

/// The `go_toolchain` and `gonb_kernel` Doctor checks.
pub async fn checks() -> Vec<DoctorCheck> {
    Vec::new()
}
