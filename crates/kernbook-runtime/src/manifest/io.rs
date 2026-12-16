//! Reads and writes `<workspace>/.kernbook`, confined to the workspace root.

use super::format::{parse_manifest, serialize_manifest, validate_manifest};
use super::types::{DiagnosticLevel, ManifestReadResult, ManifestWriteResult, WorkspaceManifest};
use crate::{Error, Result};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

const FILE_NAME: &str = ".kernbook";
/// A manifest is a few lines; anything bigger is not one.
const MAX_BYTES: u64 = 256 * 1024;

fn refuse<T>(msg: &str) -> Result<T> {
    Err(Error::Kernel(msg.to_string()))
}

/// The manifest file to read: None when absent, an error unless it is a regular file inside `root`
/// (a symlink is followed only when it stays in the root).
fn existing_manifest(root: &Path) -> Result<Option<PathBuf>> {
    let path = root.join(FILE_NAME);
    let meta = match fs::symlink_metadata(&path) {
        Ok(meta) => meta,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    if meta.file_type().is_symlink() {
        let Ok(target) = fs::canonicalize(&path) else {
            return refuse(".kernbook is a broken symlink");
        };
        if !target.starts_with(root) || !target.is_file() {
            return refuse(".kernbook is a symlink that leaves the workspace");
        }
    } else if !meta.is_file() {
        return refuse(".kernbook is not a regular file");
    }
    Ok(Some(path))
}

/// `Ok(None)` when the workspace has no `.kernbook`.
pub fn read_manifest(root: &Path) -> Result<Option<ManifestReadResult>> {
    let root = fs::canonicalize(root)?;
    let Some(path) = existing_manifest(&root)? else {
        return Ok(None);
    };
    if fs::metadata(&path)?.len() > MAX_BYTES {
        return refuse(".kernbook is too large");
    }
    let bytes = fs::read(&path)?;
    let Ok(text) = String::from_utf8(bytes) else {
        return refuse(".kernbook is not valid UTF-8");
    };
    Ok(Some(parse_manifest(&text)))
}

/// Validates, then replaces the file atomically (temp file in the same folder, then rename). Nothing is
/// written while validation reports an error. The temp name starts with a dot, so the tree watcher ignores it.
pub fn write_manifest(root: &Path, manifest: &WorkspaceManifest) -> Result<ManifestWriteResult> {
    let diagnostics = validate_manifest(manifest);
    if diagnostics
        .iter()
        .any(|d| d.level == DiagnosticLevel::Error)
    {
        return Ok(ManifestWriteResult {
            ok: false,
            diagnostics,
        });
    }
    let root = fs::canonicalize(root)?;
    existing_manifest(&root)?;
    let temp = root.join(format!("{FILE_NAME}.{}.tmp", uuid::Uuid::new_v4()));
    let written = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp)
        .and_then(|mut file| {
            file.write_all(serialize_manifest(manifest).as_bytes())?;
            file.sync_all()
        })
        .and_then(|()| fs::rename(&temp, root.join(FILE_NAME)));
    if let Err(e) = written {
        // Best effort: the temp file may not exist if creating it failed.
        let _ = fs::remove_file(&temp);
        return Err(e.into());
    }
    Ok(ManifestWriteResult {
        ok: true,
        diagnostics,
    })
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;

    fn sample() -> WorkspaceManifest {
        parse_manifest("schema_version = 1\n[workspace]\nname = \"x\"\nignore_paths = [\"data\"]")
            .manifest
            .unwrap()
    }

    #[test]
    fn missing_file_is_none() {
        let dir = tempfile::tempdir().unwrap();
        assert!(read_manifest(dir.path()).unwrap().is_none());
    }

    #[test]
    fn write_then_read_round_trips_and_leaves_no_temp_file() {
        let dir = tempfile::tempdir().unwrap();
        let m = sample();
        let result = write_manifest(dir.path(), &m).unwrap();
        assert!(result.ok);
        let read = read_manifest(dir.path()).unwrap().unwrap();
        assert_eq!(read.manifest, Some(m.clone()));
        let first = fs::read(dir.path().join(".kernbook")).unwrap();
        write_manifest(dir.path(), &m).unwrap();
        assert_eq!(fs::read(dir.path().join(".kernbook")).unwrap(), first);
        let names: Vec<_> = fs::read_dir(dir.path()).unwrap().flatten().collect();
        assert_eq!(names.len(), 1);
    }

    #[test]
    fn invalid_manifest_touches_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let mut m = sample();
        m.workspace.ignore_paths = vec!["../x".into()];
        let result = write_manifest(dir.path(), &m).unwrap();
        assert!(!result.ok);
        assert_eq!(fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[cfg(unix)]
    #[test]
    fn symlink_leaving_the_root_is_refused() {
        let outside = tempfile::tempdir().unwrap();
        fs::write(outside.path().join("m"), "schema_version = 1").unwrap();
        let dir = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path().join("m"), dir.path().join(".kernbook")).unwrap();
        assert!(read_manifest(dir.path()).is_err());
        assert!(write_manifest(dir.path(), &sample()).is_err());
        assert_eq!(
            fs::read_to_string(outside.path().join("m")).unwrap(),
            "schema_version = 1"
        );
    }

    #[cfg(unix)]
    #[test]
    fn symlink_inside_the_root_is_read() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("real.toml"), "schema_version = 1").unwrap();
        std::os::unix::fs::symlink(dir.path().join("real.toml"), dir.path().join(".kernbook"))
            .unwrap();
        assert!(
            read_manifest(dir.path())
                .unwrap()
                .unwrap()
                .manifest
                .is_some()
        );
    }

    #[test]
    fn a_directory_named_kernbook_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join(".kernbook")).unwrap();
        assert!(read_manifest(dir.path()).is_err());
    }
}
