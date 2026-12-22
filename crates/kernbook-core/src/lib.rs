pub mod dependency;
pub mod deps;
pub mod markdown;
pub mod revision;

pub use dependency::{Dependency, DependencyLanguage};
pub use revision::{ChangeSummary, summarize_change};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotebookDocument {
    pub path: String,
    pub default_kernel: String,
    /// Legacy Rust-only crates, kept in sync with the Rust entries of `dependencies`.
    #[serde(default)]
    pub crates: Vec<CrateDependency>,
    /// Unified polyglot dependencies.
    #[serde(default)]
    pub dependencies: Vec<Dependency>,
    pub cells: Vec<Cell>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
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
        /// Set by the fence attribute `pinned` (Shortcut) or `pinned background` (Background).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pin: Option<PinMode>,
        /// Set by the fence attribute `readonly`: the cell runs but cannot be edited.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        readonly: bool,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PinMode {
    /// Runs on the regular notebook kernel and keeps its session variables.
    Shortcut,
    /// Runs as an isolated OS process (servers, watchers, listeners).
    Background,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RichEncoding {
    Utf8,
    Base64,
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
    /// A rich MIME output that the host validated and capped; absent from rows cached before this variant existed.
    RichOutput {
        mime: String,
        /// UTF-8 text, or base64 when `encoding` is `base64`.
        data: String,
        encoding: RichEncoding,
        truncated: bool,
        /// Payload size before truncation; `None` when nothing was cut.
        #[serde(default)]
        original_bytes: Option<u64>,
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
    /// The language this check belongs to (`python`, `rust`), which groups checks and scopes Configure.
    #[serde(default)]
    pub language: Option<String>,
    /// Short name of the check that must be fixed first (for example `rustc`); Configure waits for it.
    #[serde(default)]
    pub requires: Option<String>,
    pub remediation_cmd: Option<String>,
    /// Auto-Configure step ids (see `kernbook_runtime::setup`) that repair this check, in run order.
    #[serde(default)]
    pub fix_steps: Vec<String>,
}

/// The engine a variable (or SQL table) lives in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VariableSource {
    Duckdb,
    Python,
    Rust,
}

/// A variable of a kernel session, or a table or view of the SQL engine, as listed in the Variables panel.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VariableInfo {
    pub name: String,
    pub var_type: String,
    /// Short text for the panel; empty when the engine cannot show a value without evaluating it.
    pub value_preview: String,
    pub source: VariableSource,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecretMeta {
    pub key: String,
    pub scope: String,
    pub masked_hint: String,
    /// Unix seconds of the last kernel start that received this secret; None until then.
    pub last_used: Option<i64>,
}
