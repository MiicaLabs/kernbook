//! Settings helpers: the runtime caches Kernbook owns, and trusted-workspace rows for display.

use super::types::{RuntimeCacheEntry, TrustedWorkspaceEntry};
use crate::{cache, deno, evcxr_config};
use std::path::{Path, PathBuf};
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;

/// Existing cache folders Kernbook places itself (Deno's `DENO_DIR`, EvCxR's shared cache, the background
/// task build folder), with their size. User projects are never measured. Go keeps its default `GOCACHE`,
/// which belongs to the user, so it is not listed.
pub fn runtime_caches() -> Vec<RuntimeCacheEntry> {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let candidates = [
        ("Deno", deno::managed_deno_dir()),
        ("Rust (EvCxR)", evcxr_config::shared_cache_dir()),
        (
            "Background tasks (Rust build)",
            home.map(|h| h.join(".cache/kernbook/background-target")),
        ),
    ];
    candidates
        .into_iter()
        .filter_map(|(label, dir)| entry(label, &dir?))
        .collect()
}

fn entry(label: &str, dir: &Path) -> Option<RuntimeCacheEntry> {
    let status = cache::status(dir);
    status.exists.then(|| RuntimeCacheEntry {
        label: label.to_owned(),
        path: dir.to_string_lossy().into_owned(),
        bytes: status.bytes,
    })
}

/// A `trusted_workspaces` row as the Settings list shows it; the time is RFC 3339 UTC.
pub fn trusted_entry(path: String, trusted_at: i64) -> TrustedWorkspaceEntry {
    TrustedWorkspaceEntry {
        path,
        trusted_at: OffsetDateTime::from_unix_timestamp(trusted_at)
            .ok()
            .and_then(|t| t.format(&Rfc3339).ok()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trusted_time_is_rfc3339_utc() {
        assert_eq!(
            trusted_entry("/w".into(), 1_700_000_000)
                .trusted_at
                .as_deref(),
            Some("2023-11-14T22:13:20Z")
        );
    }

    #[test]
    fn only_existing_folders_are_listed_with_their_size() {
        let dir = tempfile::tempdir().unwrap_or_else(|e| panic!("{e}"));
        std::fs::write(dir.path().join("f"), [0u8; 10]).unwrap_or_default();
        let e = entry("x", dir.path());
        assert_eq!(e.map(|e| e.bytes), Some(10));
        assert!(entry("x", &dir.path().join("missing")).is_none());
    }
}
