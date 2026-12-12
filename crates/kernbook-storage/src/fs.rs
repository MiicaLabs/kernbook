use std::io::Write;
use std::path::Path;
use tempfile::NamedTempFile;

/// Atomically writes notebook text via temp file + rename to prevent corruption on crash.
pub fn write_atomic(path: &Path, content: &str) -> std::io::Result<()> {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    std::fs::create_dir_all(parent)?;
    let mut tmp = NamedTempFile::new_in(parent)?;
    tmp.write_all(content.as_bytes())?;
    tmp.as_file().sync_all()?;
    tmp.persist(path).map_err(|e| e.error)?;
    Ok(())
}

/// Lists the `.md` files directly inside `dir`, sorted by file name. `.ipynb` has no codec yet.
pub fn list_notebooks(dir: &Path) -> std::io::Result<Vec<std::path::PathBuf>> {
    let mut files: Vec<_> = std::fs::read_dir(dir)?
        .flatten()
        .map(|entry| entry.path())
        .filter(|p| p.is_file() && p.extension().is_some_and(|e| e == "md"))
        .collect();
    files.sort_by(|a, b| a.file_name().cmp(&b.file_name()));
    Ok(files)
}

/// Total size in bytes of the regular files under `path`; 0 when it does not exist. Symlinks are skipped.
pub fn dir_size_bytes(path: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    entries
        .flatten()
        .map(|entry| match entry.file_type() {
            Ok(t) if t.is_dir() => dir_size_bytes(&entry.path()),
            Ok(t) if t.is_file() => entry.metadata().map(|m| m.len()).unwrap_or(0),
            _ => 0,
        })
        .sum()
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn lists_only_notebooks_sorted_and_sums_sizes() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["b.md", "a.ipynb", "notes.txt"] {
            std::fs::write(dir.path().join(name), "1234").unwrap();
        }
        std::fs::create_dir(dir.path().join("sub")).unwrap();
        std::fs::write(dir.path().join("sub/x.md"), "12").unwrap();

        let names: Vec<_> = list_notebooks(dir.path())
            .unwrap()
            .iter()
            .map(|p| p.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, ["b.md"]);
        assert_eq!(dir_size_bytes(dir.path()), 14);
        assert_eq!(dir_size_bytes(&dir.path().join("missing")), 0);
    }
}
