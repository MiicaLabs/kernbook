use kernbook_core::KernelDescriptor;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

/// Kernelspec directories in lookup order: each `$JUPYTER_PATH` entry plus `/kernels`, then the macOS user, Homebrew and system locations.
pub fn search_dirs() -> Vec<PathBuf> {
    search_dirs_from(
        std::env::var_os("JUPYTER_PATH").as_deref(),
        std::env::var_os("HOME").as_deref().map(Path::new),
    )
}

fn search_dirs_from(jupyter_path: Option<&OsStr>, home: Option<&Path>) -> Vec<PathBuf> {
    let from_env = jupyter_path
        .into_iter()
        .flat_map(std::env::split_paths)
        .filter(|dir| !dir.as_os_str().is_empty())
        .map(|dir| dir.join("kernels"));
    let user = home.map(|home| home.join("Library/Jupyter/kernels"));
    from_env
        .chain(user)
        .chain(
            [
                "/opt/homebrew/share/jupyter/kernels",
                "/usr/local/share/jupyter/kernels",
            ]
            .map(PathBuf::from),
        )
        .collect()
}

/// Lists the Jupyter kernelspecs found under `<dir>/<name>/kernel.json` in each of `dirs`.
/// A name found in several directories is listed once, from the first one.
pub fn discover_kernels(dirs: &[PathBuf]) -> Vec<KernelDescriptor> {
    let mut kernels: Vec<KernelDescriptor> = Vec::new();
    for dir in dirs {
        let Ok(entries) = std::fs::read_dir(dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if kernels.iter().any(|k| k.name == name) {
                continue;
            }
            let Some(spec) = std::fs::read(entry.path().join("kernel.json"))
                .ok()
                .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
            else {
                continue;
            };
            kernels.push(KernelDescriptor {
                display_name: spec["display_name"].as_str().unwrap_or(&name).to_string(),
                language: spec["language"].as_str().unwrap_or_default().to_string(),
                spec_dir: entry.path().to_string_lossy().into_owned(),
                name,
            });
        }
    }
    kernels.sort_by(|a, b| a.name.cmp(&b.name));
    kernels
}

/// Path of the kernelspec called `name` in the first of `dirs` that has it.
/// `name` comes from the webview, so anything that could leave a directory is refused.
pub fn spec_dir(dirs: &[PathBuf], name: &str) -> Option<PathBuf> {
    if name.is_empty() || name.starts_with('.') || name.contains(['/', '\\']) {
        return None;
    }
    dirs.iter()
        .map(|dir| dir.join(name))
        .find(|spec| spec.join("kernel.json").is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_spec(dir: &Path, name: &str, display_name: &str) {
        let spec = dir.join(name);
        std::fs::create_dir_all(&spec).unwrap_or_default();
        std::fs::write(
            spec.join("kernel.json"),
            format!(r#"{{"display_name":"{display_name}","language":"{name}"}}"#),
        )
        .unwrap_or_default();
    }

    #[test]
    fn reads_kernelspec_and_skips_dirs_without_one() {
        let dir = std::env::temp_dir().join(format!("kernbook-kernels-{}", std::process::id()));
        write_spec(&dir, "rust", "Rust");
        std::fs::create_dir_all(dir.join("empty")).unwrap_or_default();
        let dirs = [dir.clone()];
        let found = discover_kernels(&dirs);
        let by_name = spec_dir(&dirs, "rust");
        let without_spec = spec_dir(&dirs, "empty");
        let escaping = spec_dir(&dirs, "../rust");
        std::fs::remove_dir_all(&dir).unwrap_or_default();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].display_name, "Rust");
        assert_eq!(found[0].language, "rust");
        assert!(by_name.is_some());
        assert!(without_spec.is_none());
        assert!(escaping.is_none());
    }

    #[test]
    fn first_directory_wins_for_a_repeated_kernel_name() {
        let root = std::env::temp_dir().join(format!("kernbook-multi-{}", std::process::id()));
        let (first, second) = (root.join("first"), root.join("second"));
        write_spec(&first, "rust", "Rust (first)");
        write_spec(&second, "rust", "Rust (second)");
        write_spec(&second, "python3", "Python 3");
        let dirs = [root.join("missing"), first.clone(), second.clone()];
        let found = discover_kernels(&dirs);
        let rust = spec_dir(&dirs, "rust");
        let python = spec_dir(&dirs, "python3");
        std::fs::remove_dir_all(&root).unwrap_or_default();
        let shown: Vec<_> = found.iter().map(|k| k.display_name.as_str()).collect();
        assert_eq!(shown, ["Python 3", "Rust (first)"]);
        assert_eq!(rust, Some(first.join("rust")));
        assert_eq!(python, Some(second.join("python3")));
    }

    #[test]
    fn search_order_is_jupyter_path_then_user_then_homebrew_then_usr_local() {
        let dirs = search_dirs_from(Some(OsStr::new("/a:/b")), Some(Path::new("/Users/me")));
        let expected = [
            "/a/kernels",
            "/b/kernels",
            "/Users/me/Library/Jupyter/kernels",
            "/opt/homebrew/share/jupyter/kernels",
            "/usr/local/share/jupyter/kernels",
        ];
        assert_eq!(dirs, expected.map(PathBuf::from));
        assert_eq!(search_dirs_from(None, None).len(), 2);
    }
}
