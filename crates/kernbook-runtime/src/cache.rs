//! Size and bounded purge of EvCxR's shared compile cache. Nothing here follows a symlink.

use std::ffi::OsStr;
use std::path::Path;

use serde::Serialize;

use crate::evcxr_config::CACHE_DIR_NAME;
use crate::{Error, Result};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CacheStatus {
    pub bytes: u64,
    pub exists: bool,
}

/// Size of `dir`; `{ bytes: 0, exists: false }` when it is absent or is not a plain directory.
pub fn status(dir: &Path) -> CacheStatus {
    match std::fs::symlink_metadata(dir) {
        Ok(meta) if meta.is_dir() => CacheStatus {
            bytes: size(dir),
            exists: true,
        },
        _ => CacheStatus {
            bytes: 0,
            exists: false,
        },
    }
}

/// Total size in bytes of the regular files under `dir`. Symlinks count for nothing and are not entered.
pub fn size(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .map(|entry| match entry.file_type() {
            Ok(t) if t.is_dir() => size(&entry.path()),
            Ok(t) if t.is_file() => entry.metadata().map_or(0, |m| m.len()),
            _ => 0,
        })
        .sum()
}

/// Empties `dir`, which must be EvCxR's cache folder, and returns the bytes freed; the folder itself stays.
/// Refused unless `dir` is named `evcxr`, is a real directory (not a symlink), is not `$HOME`, and its
/// canonical path is its canonical parent plus `evcxr`. Children are removed without following links:
/// a symlink is unlinked, its target is never touched. An absent `dir` frees 0.
pub fn purge(dir: &Path) -> Result<u64> {
    let refuse = |why: &str| Error::Kernel(format!("refusing to purge {}: {why}", dir.display()));
    if dir.file_name() != Some(OsStr::new(CACHE_DIR_NAME)) {
        return Err(refuse("it is not named evcxr"));
    }
    match std::fs::symlink_metadata(dir) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(0),
        Err(e) => return Err(e.into()),
        Ok(meta) if !meta.is_dir() => return Err(refuse("it is a symlink or not a directory")),
        Ok(_) => {}
    }
    let canonical = std::fs::canonicalize(dir)?;
    let parent = dir.parent().ok_or_else(|| refuse("it has no parent"))?;
    if canonical != std::fs::canonicalize(parent)?.join(CACHE_DIR_NAME) {
        return Err(refuse("it resolves outside its parent folder"));
    }
    let home = std::env::var_os("HOME").and_then(|h| std::fs::canonicalize(h).ok());
    if home.as_deref() == Some(canonical.as_path()) {
        return Err(refuse("it is the home folder"));
    }

    let freed = size(dir);
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        if entry.file_type()?.is_dir() {
            std::fs::remove_dir_all(entry.path())?;
        } else {
            std::fs::remove_file(entry.path())?;
        }
    }
    Ok(freed)
}
