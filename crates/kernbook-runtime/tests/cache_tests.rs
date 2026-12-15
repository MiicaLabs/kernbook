//! Size and bounded purge of the shared EvCxR cache.
#![allow(clippy::unwrap_used)]

use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};

use kernbook_runtime::cache::{CacheStatus, purge, size, status};

/// `<tmp>/evcxr` with two entries: a 5-byte file and a folder holding 3 bytes.
fn cache(root: &Path) -> PathBuf {
    let dir = root.join("evcxr");
    fs::create_dir_all(dir.join("abc123")).unwrap();
    fs::write(dir.join("meta"), "12345").unwrap();
    fs::write(dir.join("abc123/lib.dylib"), "123").unwrap();
    dir
}

#[test]
fn an_absent_cache_is_empty_and_purges_to_nothing() {
    let root = tempfile::tempdir().unwrap();
    let dir = root.path().join("evcxr");
    assert_eq!(
        status(&dir),
        CacheStatus {
            bytes: 0,
            exists: false
        }
    );
    assert_eq!(purge(&dir).unwrap(), 0);
}

#[test]
fn status_counts_every_file_below_the_folder() {
    let root = tempfile::tempdir().unwrap();
    let dir = cache(root.path());
    assert_eq!(size(&dir), 8);
    assert_eq!(
        status(&dir),
        CacheStatus {
            bytes: 8,
            exists: true
        }
    );
}

#[test]
fn purge_empties_the_folder_keeps_it_and_leaves_its_siblings_alone() {
    let root = tempfile::tempdir().unwrap();
    let dir = cache(root.path());
    fs::write(root.path().join("sibling.txt"), "keep").unwrap();
    fs::create_dir(root.path().join("other")).unwrap();
    fs::write(root.path().join("other/file"), "keep").unwrap();

    assert_eq!(purge(&dir).unwrap(), 8);

    assert!(dir.is_dir());
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
    assert_eq!(fs::read(root.path().join("sibling.txt")).unwrap(), b"keep");
    assert_eq!(fs::read(root.path().join("other/file")).unwrap(), b"keep");
}

#[test]
fn purge_refuses_a_folder_that_is_not_named_evcxr() {
    let root = tempfile::tempdir().unwrap();
    let dir = root.path().join("documents");
    fs::create_dir(&dir).unwrap();
    fs::write(dir.join("precious"), "data").unwrap();

    assert!(purge(&dir).is_err());
    assert!(purge(root.path()).is_err());
    assert_eq!(fs::read(dir.join("precious")).unwrap(), b"data");
}

#[test]
fn purge_refuses_a_symlinked_root_and_leaves_its_target_alone() {
    let root = tempfile::tempdir().unwrap();
    let real = root.path().join("real");
    fs::create_dir(&real).unwrap();
    fs::write(real.join("precious"), "data").unwrap();
    let link = root.path().join("evcxr");
    symlink(&real, &link).unwrap();

    assert!(purge(&link).is_err());
    assert_eq!(fs::read(real.join("precious")).unwrap(), b"data");
    assert_eq!(
        status(&link),
        CacheStatus {
            bytes: 0,
            exists: false
        }
    );
}

#[test]
fn purge_unlinks_symlinks_inside_without_following_them() {
    let root = tempfile::tempdir().unwrap();
    let dir = cache(root.path());
    let outside = root.path().join("outside");
    fs::create_dir(&outside).unwrap();
    fs::write(outside.join("precious"), "data").unwrap();
    symlink(&outside, dir.join("link-to-dir")).unwrap();
    symlink(outside.join("precious"), dir.join("link-to-file")).unwrap();

    // Links count for nothing, and are removed themselves.
    assert_eq!(purge(&dir).unwrap(), 8);

    assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
    assert_eq!(fs::read(outside.join("precious")).unwrap(), b"data");
}
