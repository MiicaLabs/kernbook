//! Parse, validate and serialize the `.kernbook` TOML. Pure functions: no file is touched here.

use super::types::{
    DiagnosticLevel, ManifestDiagnostic, ManifestReadResult, ManifestRuntimes, ManifestSync,
    ManifestWorkspace, WorkspaceManifest,
};
use toml::{Table, Value};

pub const SCHEMA_VERSION: u32 = 1;
const LANGUAGES: [&str; 6] = ["sql", "python", "rust", "ts", "js", "go"];
const RUNTIMES: [&str; 6] = ["rust", "python", "sql", "ts", "js", "go"];

fn diag(level: DiagnosticLevel, field: &str, message: impl Into<String>) -> ManifestDiagnostic {
    ManifestDiagnostic {
        level,
        field: (!field.is_empty()).then(|| field.to_owned()),
        message: message.into(),
    }
}

fn error(field: &str, message: impl Into<String>) -> ManifestDiagnostic {
    diag(DiagnosticLevel::Error, field, message)
}

fn is_secret_key(key: &str) -> bool {
    let key = key.to_ascii_lowercase();
    key.ends_with("_key")
        || key.ends_with("_token")
        || key.ends_with("_secret")
        || matches!(key.as_str(), "password" | "token" | "secret")
}

/// Rejects secret-looking keys at any depth, and the `[secrets]` / `[env]` sections.
fn scan_secrets(table: &Table, prefix: &str, out: &mut Vec<ManifestDiagnostic>) {
    for (key, value) in table {
        let field = if prefix.is_empty() {
            key.clone()
        } else {
            format!("{prefix}.{key}")
        };
        let section =
            prefix.is_empty() && matches!(key.to_ascii_lowercase().as_str(), "secrets" | "env");
        if section || is_secret_key(key) {
            out.push(error(
                &field,
                "a manifest never holds secrets or environment values: store them in the OS keychain (Settings > Secrets)",
            ));
            continue;
        }
        match value {
            Value::Table(t) => scan_secrets(t, &field, out),
            Value::Array(items) => {
                for item in items {
                    if let Value::Table(t) = item {
                        scan_secrets(t, &field, out);
                    }
                }
            }
            _ => {}
        }
    }
}

fn warn_unknown(table: &Table, known: &[&str], prefix: &str, out: &mut Vec<ManifestDiagnostic>) {
    for key in table.keys().filter(|k| !known.contains(&k.as_str())) {
        let field = if prefix.is_empty() {
            key.clone()
        } else {
            format!("{prefix}.{key}")
        };
        out.push(diag(
            DiagnosticLevel::Warning,
            &field,
            "unknown field, ignored (written by a newer Kernbook?)",
        ));
    }
}

/// The section `name` as a table, or an Error diagnostic when it has another type.
fn section<'a>(
    root: &'a Table,
    name: &str,
    out: &mut Vec<ManifestDiagnostic>,
) -> Option<&'a Table> {
    match root.get(name) {
        None => None,
        Some(Value::Table(t)) => Some(t),
        Some(_) => {
            out.push(error(name, "must be a table"));
            None
        }
    }
}

fn opt_string(
    table: &Table,
    section: &str,
    key: &str,
    out: &mut Vec<ManifestDiagnostic>,
) -> Option<String> {
    match table.get(key)? {
        Value::String(s) => Some(s.clone()),
        _ => {
            out.push(error(&format!("{section}.{key}"), "must be a string"));
            None
        }
    }
}

fn string_list(
    table: &Table,
    section: &str,
    key: &str,
    out: &mut Vec<ManifestDiagnostic>,
) -> Vec<String> {
    let field = format!("{section}.{key}");
    match table.get(key) {
        None => Vec::new(),
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|v| match v {
                Value::String(s) => Some(s.clone()),
                _ => {
                    out.push(error(&field, "must only contain strings"));
                    None
                }
            })
            .collect(),
        Some(_) => {
            out.push(error(&field, "must be an array of strings"));
            Vec::new()
        }
    }
}

/// Parses `.kernbook` text. `manifest` is None as soon as one diagnostic is an Error.
pub fn parse_manifest(text: &str) -> ManifestReadResult {
    let mut diagnostics = Vec::new();
    let root: Table = match toml::from_str(text) {
        Ok(root) => root,
        Err(e) => {
            diagnostics.push(error("", format!("invalid TOML: {e}")));
            return ManifestReadResult {
                manifest: None,
                diagnostics,
            };
        }
    };
    scan_secrets(&root, "", &mut diagnostics);
    warn_unknown(
        &root,
        &["schema_version", "workspace", "runtimes", "sync"],
        "",
        &mut diagnostics,
    );

    let schema_version = match root.get("schema_version") {
        Some(Value::Integer(v)) => u32::try_from(*v).unwrap_or(0),
        Some(_) => {
            diagnostics.push(error("schema_version", "must be an integer"));
            0
        }
        None => {
            diagnostics.push(error("schema_version", "is required"));
            0
        }
    };

    let mut manifest = WorkspaceManifest {
        schema_version,
        workspace: ManifestWorkspace::default(),
        runtimes: ManifestRuntimes::default(),
        sync: ManifestSync::default(),
    };
    if let Some(t) = section(&root, "workspace", &mut diagnostics) {
        warn_unknown(
            t,
            &["name", "description", "default_language", "ignore_paths"],
            "workspace",
            &mut diagnostics,
        );
        manifest.workspace = ManifestWorkspace {
            name: opt_string(t, "workspace", "name", &mut diagnostics),
            description: opt_string(t, "workspace", "description", &mut diagnostics),
            default_language: opt_string(t, "workspace", "default_language", &mut diagnostics),
            ignore_paths: string_list(t, "workspace", "ignore_paths", &mut diagnostics),
        };
    }
    if let Some(t) = section(&root, "runtimes", &mut diagnostics) {
        warn_unknown(t, &["enabled"], "runtimes", &mut diagnostics);
        manifest.runtimes.enabled = string_list(t, "runtimes", "enabled", &mut diagnostics);
    }
    if let Some(t) = section(&root, "sync", &mut diagnostics) {
        warn_unknown(
            t,
            &["default_branch", "auto_fetch"],
            "sync",
            &mut diagnostics,
        );
        manifest.sync.default_branch = opt_string(t, "sync", "default_branch", &mut diagnostics);
        match t.get("auto_fetch") {
            None => {}
            Some(Value::Boolean(b)) => manifest.sync.auto_fetch = *b,
            Some(_) => diagnostics.push(error("sync.auto_fetch", "must be a boolean")),
        }
    }

    // Only the semantic checks of values that parsed; a wrong type was already reported above.
    let version_reported = diagnostics
        .iter()
        .any(|d| d.field.as_deref() == Some("schema_version"));
    diagnostics.extend(
        validate_manifest(&manifest)
            .into_iter()
            .filter(|d| !(version_reported && d.field.as_deref() == Some("schema_version"))),
    );
    let has_error = diagnostics
        .iter()
        .any(|d| d.level == DiagnosticLevel::Error);
    ManifestReadResult {
        manifest: (!has_error).then_some(manifest),
        diagnostics,
    }
}

fn is_unsafe_path(entry: &str) -> bool {
    let bytes = entry.as_bytes();
    entry.starts_with(['/', '\\'])
        || (bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':')
        || entry.split(['/', '\\']).any(|part| part == "..")
}

/// Semantic checks of a manifest, shared by the parser and the writer. Errors only.
pub fn validate_manifest(m: &WorkspaceManifest) -> Vec<ManifestDiagnostic> {
    let mut out = Vec::new();
    if m.schema_version != SCHEMA_VERSION {
        out.push(error(
            "schema_version",
            format!(
                "unsupported version {}, this Kernbook reads version {SCHEMA_VERSION}",
                m.schema_version
            ),
        ));
    }
    if let Some(lang) = &m.workspace.default_language
        && !LANGUAGES.contains(&lang.as_str())
    {
        out.push(error(
            "workspace.default_language",
            format!("'{lang}' is not one of {}", LANGUAGES.join(", ")),
        ));
    }
    for entry in &m.workspace.ignore_paths {
        if entry.trim().is_empty() {
            out.push(error("workspace.ignore_paths", "entries must not be empty"));
        } else if entry.contains('\0') || is_unsafe_path(entry) {
            out.push(error(
                "workspace.ignore_paths",
                format!("'{entry}' must be a relative path without '..'"),
            ));
        }
    }
    for name in &m.runtimes.enabled {
        if !RUNTIMES.contains(&name.as_str()) {
            out.push(error(
                "runtimes.enabled",
                format!(
                    "unknown runtime '{name}', expected one of {}",
                    RUNTIMES.join(", ")
                ),
            ));
        }
    }
    if let Some(branch) = &m.sync.default_branch
        && (branch.trim().is_empty() || branch.chars().any(char::is_control))
    {
        out.push(error(
            "sync.default_branch",
            "must be a non-empty branch name",
        ));
    }
    out
}

fn quote(s: &str) -> String {
    Value::String(s.to_owned()).to_string()
}

fn list(key: &str, items: &[String]) -> String {
    if items.is_empty() {
        return format!("{key} = []\n");
    }
    let lines: String = items.iter().map(|i| format!("  {},\n", quote(i))).collect();
    format!("{key} = [\n{lines}]\n")
}

/// Fixed key order and layout, so a round trip is byte-identical and diffs stay small.
pub fn serialize_manifest(m: &WorkspaceManifest) -> String {
    let mut out = format!("schema_version = {}\n\n[workspace]\n", m.schema_version);
    for (key, value) in [
        ("name", &m.workspace.name),
        ("description", &m.workspace.description),
        ("default_language", &m.workspace.default_language),
    ] {
        if let Some(v) = value {
            out.push_str(&format!("{key} = {}\n", quote(v)));
        }
    }
    out.push_str(&list("ignore_paths", &m.workspace.ignore_paths));
    out.push_str("\n[runtimes]\n");
    out.push_str(&list("enabled", &m.runtimes.enabled));
    out.push_str("\n[sync]\n");
    if let Some(branch) = &m.sync.default_branch {
        out.push_str(&format!("default_branch = {}\n", quote(branch)));
    }
    out.push_str(&format!("auto_fetch = {}\n", m.sync.auto_fetch));
    out
}

#[cfg(test)]
#[allow(clippy::expect_used)]
mod tests {
    use super::*;

    const FULL: &str = r#"schema_version = 1
[workspace]
name = "Demo"
description = "d\"q"
default_language = "python"
ignore_paths = ["data", "out/tmp"]
[runtimes]
enabled = ["python", "sql"]
[sync]
default_branch = "main"
auto_fetch = true
"#;

    fn errors(text: &str) -> Vec<ManifestDiagnostic> {
        parse_manifest(text)
            .diagnostics
            .into_iter()
            .filter(|d| d.level == DiagnosticLevel::Error)
            .collect()
    }

    fn fields(diags: &[ManifestDiagnostic]) -> Vec<&str> {
        diags.iter().filter_map(|d| d.field.as_deref()).collect()
    }

    #[test]
    fn round_trip_is_deterministic() {
        let first = parse_manifest(FULL);
        let manifest = first.manifest.expect("valid manifest");
        assert!(first.diagnostics.is_empty());
        let text = serialize_manifest(&manifest);
        let again = parse_manifest(&text).manifest.expect("still valid");
        assert_eq!(again, manifest);
        assert_eq!(serialize_manifest(&again), text);
    }

    #[test]
    fn minimal_manifest_gets_defaults() {
        let m = parse_manifest("schema_version = 1")
            .manifest
            .expect("valid");
        assert_eq!(m.workspace, ManifestWorkspace::default());
        assert!(!m.sync.auto_fetch);
    }

    #[test]
    fn invalid_values_name_their_field() {
        let bad =
            |snippet: &str| fields(&errors(&format!("schema_version = 1\n{snippet}"))).join(",");
        assert_eq!(
            bad("[workspace]\ndefault_language = \"cobol\""),
            "workspace.default_language"
        );
        assert_eq!(
            bad("[workspace]\nignore_paths = [\"a/../b\"]"),
            "workspace.ignore_paths"
        );
        assert_eq!(
            bad("[workspace]\nignore_paths = [\"/etc\"]"),
            "workspace.ignore_paths"
        );
        assert_eq!(
            bad("[workspace]\nignore_paths = [\"C:\\\\x\"]"),
            "workspace.ignore_paths"
        );
        assert_eq!(
            bad("[workspace]\nignore_paths = [\"\"]"),
            "workspace.ignore_paths"
        );
        assert_eq!(bad("[runtimes]\nenabled = [\"ruby\"]"), "runtimes.enabled");
        assert_eq!(bad("[sync]\nauto_fetch = \"yes\""), "sync.auto_fetch");
        assert_eq!(bad("[workspace]\nname = 3"), "workspace.name");
        assert_eq!(bad("workspace = 3"), "workspace");
    }

    #[test]
    fn schema_version_is_checked() {
        assert_eq!(fields(&errors("schema_version = 2")), ["schema_version"]);
        assert_eq!(
            fields(&errors("schema_version = \"1\"")),
            ["schema_version"]
        );
        assert_eq!(fields(&errors("")), ["schema_version"]);
        assert!(parse_manifest("schema_version = 2").manifest.is_none());
    }

    #[test]
    fn secrets_are_rejected_at_any_depth() {
        for snippet in [
            "[secrets]\na = \"b\"",
            "[ENV]\nA = \"b\"",
            "[workspace]\nAPI_KEY = \"x\"",
            "[sync]\nGithub_Token = \"x\"",
            "[workspace]\ndb_secret = \"x\"",
            "[workspace]\nPassword = \"x\"",
            "[workspace.nested.deep]\nstripe_key = \"x\"",
        ] {
            let text = format!("schema_version = 1\n{snippet}");
            let result = parse_manifest(&text);
            assert!(result.manifest.is_none(), "{snippet}");
            assert!(
                result
                    .diagnostics
                    .iter()
                    .any(|d| d.message.contains("keychain")),
                "{snippet}"
            );
        }
    }

    #[test]
    fn unknown_fields_only_warn() {
        let result = parse_manifest("schema_version = 1\nfuture = 1\n[sync]\nmode = \"x\"");
        assert!(result.manifest.is_some());
        assert_eq!(fields(&result.diagnostics), ["future", "sync.mode"]);
        assert!(
            result
                .diagnostics
                .iter()
                .all(|d| d.level == DiagnosticLevel::Warning)
        );
    }

    #[test]
    fn invalid_toml_is_one_whole_file_error() {
        let diags = errors("schema_version = ");
        assert_eq!(diags.len(), 1);
        assert_eq!(diags[0].field, None);
    }
}
