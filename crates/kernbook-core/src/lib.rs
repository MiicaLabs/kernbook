pub mod deps;
pub mod markdown;

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotebookDocument {
    pub path: String,
    pub default_kernel: String,
    pub crates: Vec<CrateDependency>,
    pub cells: Vec<Cell>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CrateDependency {
    pub name: String,
    pub version: String,
    pub features: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Cell {
    Markdown {
        id: String,
        source: String,
    },
    Code {
        id: String,
        language: String,
        source: String,
        execution_count: Option<usize>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct KernelDescriptor {
    pub name: String,
    pub display_name: String,
    pub language: String,
    pub spec_dir: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StreamKind {
    Stdout,
    Stderr,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum KernelStatus {
    Starting,
    Busy,
    Idle,
}

pub type MimeBundle = BTreeMap<String, serde_json::Value>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ExecutionEvent {
    Status {
        status: KernelStatus,
    },
    Stream {
        stream: StreamKind,
        text: String,
    },
    ExecuteResult {
        execution_count: usize,
        data: MimeBundle,
    },
    DisplayData {
        data: MimeBundle,
    },
    /// A query result for the UI to draw as a table; cells are already formatted as text.
    Table {
        columns: Vec<String>,
        rows: Vec<Vec<String>>,
        /// Rows the query produced, which can exceed `rows.len()` when `truncated`.
        total_rows: usize,
        truncated: bool,
    },
    Error {
        ename: String,
        evalue: String,
        traceback: Vec<String>,
    },
    Completed {
        duration_ms: u128,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CheckSeverity {
    Ok,
    Warning,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DoctorCheck {
    pub id: String,
    pub title: String,
    pub detail: String,
    pub badge: String,
    pub severity: CheckSeverity,
    pub remediation_cmd: Option<String>,
    /// Auto-Configure step ids (see `kernbook_runtime::setup`) that repair this check, in run order.
    #[serde(default)]
    pub fix_steps: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecretMeta {
    pub key: String,
    pub scope: String,
    pub masked_hint: String,
    /// Unix seconds of the last kernel start that received this secret; None until then.
    pub last_used: Option<i64>,
}
