//! Wire types of the manifest, cache and trust commands.

use serde::{Deserialize, Serialize};

/// `<workspace>/.kernbook`: declarative TOML only. It never runs anything, never holds a secret and never
/// changes a workspace's trust.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WorkspaceManifest {
    pub schema_version: u32,
    #[serde(default)]
    pub workspace: ManifestWorkspace,
    #[serde(default)]
    pub runtimes: ManifestRuntimes,
    #[serde(default)]
    pub sync: ManifestSync,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct ManifestWorkspace {
    pub name: Option<String>,
    pub description: Option<String>,
    /// One of `sql`, `python`, `rust`, `ts`, `js`, `go`.
    pub default_language: Option<String>,
    /// Relative paths hidden from the tree; `..` and absolute paths are rejected.
    #[serde(default)]
    pub ignore_paths: Vec<String>,
}

/// Hints only: runtime names, never binary paths or commands.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct ManifestRuntimes {
    /// Subset of `rust`, `python`, `sql`, `ts`, `js`, `go`.
    #[serde(default)]
    pub enabled: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct ManifestSync {
    pub default_branch: Option<String>,
    #[serde(default)]
    pub auto_fetch: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiagnosticLevel {
    Error,
    Warning,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManifestDiagnostic {
    pub level: DiagnosticLevel,
    /// Dotted field, e.g. `workspace.ignore_paths`; None for the whole file.
    pub field: Option<String>,
    pub message: String,
}

/// Outcome of `cmd_read_workspace_manifest` when a `.kernbook` file exists. `manifest` is None when it has errors.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManifestReadResult {
    pub manifest: Option<WorkspaceManifest>,
    pub diagnostics: Vec<ManifestDiagnostic>,
}

/// Outcome of `cmd_write_workspace_manifest`: nothing is written while `ok` is false.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManifestWriteResult {
    pub ok: bool,
    pub diagnostics: Vec<ManifestDiagnostic>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuntimeCacheEntry {
    pub label: String,
    pub path: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CacheStats {
    pub output_cache_path: String,
    pub output_cache_bytes: u64,
    pub runtime_caches: Vec<RuntimeCacheEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TrustedWorkspaceEntry {
    pub path: String,
    /// RFC 3339 UTC time, when known.
    pub trusted_at: Option<String>,
}
