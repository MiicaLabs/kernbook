//! What the Doctor shows about the Rust kernel's startup, measured by the pool.

use serde::Serialize;

/// Durations in milliseconds; each field stays `None` until it has been measured.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct KernelTimingReport {
    /// From launching the kernel process to its `kernel_info_reply`.
    pub spawn_to_ready_ms: Option<u64>,
    /// The warm-up cells (`:cache 500`, `let _ = 0;`).
    pub warmup_cell_ms: Option<u64>,
    /// The first cell the user ran on a kernel the pool handed out. Target: under 1000 on a warm hit.
    pub first_user_cell_ms: Option<u64>,
    /// Whether that kernel came from the warm slot (`true`) or was spawned for the notebook (`false`).
    pub first_user_from_warm_slot: Option<bool>,
}
