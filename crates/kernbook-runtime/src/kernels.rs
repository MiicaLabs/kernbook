use kernbook_core::KernelDescriptor;
use std::path::{Path, PathBuf};

/// Where Jupyter kernelspecs live on macOS.
pub fn default_dir() -> Option<PathBuf> {
    Some(Path::new(&std::env::var_os("HOME")?).join("Library/Jupyter/kernels"))
}

/// Lists the Jupyter kernelspecs found under `<dir>/<name>/kernel.json`.
pub fn discover_kernels(dir: &Path) -> Vec<KernelDescriptor> {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut kernels: Vec<_> = entries
        .flatten()
        .filter_map(|entry| {
            let spec: serde_json::Value =
                serde_json::from_slice(&std::fs::read(entry.path().join("kernel.json")).ok()?)
                    .ok()?;
            let name = entry.file_name().to_string_lossy().into_owned();
            Some(KernelDescriptor {
                display_name: spec["display_name"].as_str().unwrap_or(&name).to_string(),
                language: spec["language"].as_str().unwrap_or_default().to_string(),
                spec_dir: entry.path().to_string_lossy().into_owned(),
                name,
            })
        })
        .collect();
    kernels.sort_by(|a, b| a.name.cmp(&b.name));
    kernels
}

/// Path of the kernelspec called `name` under `dir`, if it exists.
/// `name` comes from the webview, so anything that could leave `dir` is refused.
pub fn spec_dir(dir: &Path, name: &str) -> Option<PathBuf> {
    if name.is_empty() || name.starts_with('.') || name.contains(['/', '\\']) {
        return None;
    }
    let spec = dir.join(name);
    spec.join("kernel.json").is_file().then_some(spec)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_kernelspec_and_skips_dirs_without_one() {
        let dir = std::env::temp_dir().join(format!("kernbook-kernels-{}", std::process::id()));
        let spec = dir.join("rust");
        std::fs::create_dir_all(&spec).unwrap_or_default();
        std::fs::create_dir_all(dir.join("empty")).unwrap_or_default();
        std::fs::write(
            spec.join("kernel.json"),
            r#"{"display_name":"Rust","language":"rust"}"#,
        )
        .unwrap_or_default();
        let found = discover_kernels(&dir);
        let by_name = spec_dir(&dir, "rust");
        let without_spec = spec_dir(&dir, "empty");
        let escaping = spec_dir(&dir, "../rust");
        std::fs::remove_dir_all(&dir).unwrap_or_default();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].display_name, "Rust");
        assert_eq!(found[0].language, "rust");
        assert!(by_name.is_some());
        assert!(without_spec.is_none());
        assert!(escaping.is_none());
    }
}
