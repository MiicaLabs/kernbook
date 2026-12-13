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

/// Where kernelspecs are looked up: the standard directories, then the kernelspecs `jupyter kernelspec list` reports.
/// A Homebrew JupyterLab keeps its `python3` inside its own prefix, and ipykernel's own spec has no `kernel.json` on disk,
/// so a listed kernelspec is kept as the JSON `jupyter` printed.
pub struct KernelSearch {
    dirs: Vec<PathBuf>,
    listed: Vec<ListedSpec>,
}

/// One entry of `jupyter kernelspec list --json`.
#[derive(Debug, PartialEq)]
struct ListedSpec {
    name: String,
    resource_dir: PathBuf,
    spec: serde_json::Value,
}

impl KernelSearch {
    pub fn new() -> Self {
        let jupyter = crate::toolpath::find_tool("jupyter");
        Self {
            dirs: search_dirs(),
            listed: jupyter_specs(jupyter.as_deref()),
        }
    }

    /// Also searches `dir`, the kernelspec folder the app manages, after the standard ones: a kernel
    /// the user registered under the same name keeps priority.
    pub fn with_managed_dir(mut self, dir: PathBuf) -> Self {
        self.dirs.push(dir);
        self
    }

    /// The kernelspecs of the standard directories, plus the listed ones whose name is not already taken.
    pub fn discover(&self) -> Vec<KernelDescriptor> {
        let mut kernels = discover_kernels(&self.dirs);
        for listed in &self.listed {
            if !kernels.iter().any(|k| k.name == listed.name) {
                kernels.push(listed.descriptor());
            }
        }
        kernels.sort_by(|a, b| a.name.cmp(&b.name));
        kernels
    }

    /// The `kernel.json` content of the kernelspec called `name`; a standard directory wins over a listed one.
    pub fn spec(&self, name: &str) -> Option<serde_json::Value> {
        spec_dir(&self.dirs, name)
            .and_then(|dir| std::fs::read(dir.join("kernel.json")).ok())
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .or_else(|| {
                self.listed
                    .iter()
                    .find(|listed| listed.name == name)
                    .map(|listed| listed.spec.clone())
            })
    }
}

impl Default for KernelSearch {
    fn default() -> Self {
        Self::new()
    }
}

impl ListedSpec {
    fn descriptor(&self) -> KernelDescriptor {
        KernelDescriptor {
            display_name: self.spec["display_name"]
                .as_str()
                .unwrap_or(&self.name)
                .to_string(),
            language: self.spec["language"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
            spec_dir: self.resource_dir.to_string_lossy().into_owned(),
            name: self.name.clone(),
        }
    }
}

/// The kernelspecs reported by `<jupyter> kernelspec list --json`.
/// Empty when there is no `jupyter`, or when it fails, prints something else or takes over 5 s.
fn jupyter_specs(jupyter: Option<&Path>) -> Vec<ListedSpec> {
    let Some(jupyter) = jupyter else {
        return Vec::new();
    };
    let Ok(mut child) = std::process::Command::new(jupyter)
        .args(["kernelspec", "list", "--json"])
        .env("PATH", crate::toolpath::augmented_path())
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
    else {
        return Vec::new();
    };
    let Some(mut stdout) = child.stdout.take() else {
        return Vec::new();
    };
    // Read on a thread so the deadline below also covers a command that never closes its output.
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        std::io::Read::read_to_end(&mut stdout, &mut bytes).unwrap_or_default();
        tx.send(bytes).unwrap_or_default();
    });
    let bytes = rx.recv_timeout(std::time::Duration::from_secs(5));
    child.kill().unwrap_or_default();
    child.wait().unwrap_or_default();
    bytes
        .map(|bytes| parse_kernelspec_list(&bytes))
        .unwrap_or_default()
}

/// The name, `resource_dir` and `spec` of each kernelspec in the JSON of `jupyter kernelspec list --json`.
fn parse_kernelspec_list(json: &[u8]) -> Vec<ListedSpec> {
    let Ok(listing) = serde_json::from_slice::<serde_json::Value>(json) else {
        return Vec::new();
    };
    listing["kernelspecs"]
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(name, _)| !name.is_empty() && !name.contains(['/', '\\']))
        .filter_map(|(name, spec)| {
            Some(ListedSpec {
                name: name.clone(),
                resource_dir: PathBuf::from(spec["resource_dir"].as_str()?),
                spec: spec["spec"].clone(),
            })
        })
        .collect()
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
            if let Some(kernel) = read_descriptor(name, &entry.path()) {
                kernels.push(kernel);
            }
        }
    }
    kernels.sort_by(|a, b| a.name.cmp(&b.name));
    kernels
}

/// Reads `<dir>/kernel.json`; `None` when it is missing or is not JSON.
fn read_descriptor(name: String, dir: &Path) -> Option<KernelDescriptor> {
    let spec: serde_json::Value =
        serde_json::from_slice(&std::fs::read(dir.join("kernel.json")).ok()?).ok()?;
    Some(KernelDescriptor {
        display_name: spec["display_name"].as_str().unwrap_or(&name).to_string(),
        language: spec["language"].as_str().unwrap_or_default().to_string(),
        spec_dir: dir.to_string_lossy().into_owned(),
        name,
    })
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

    #[tokio::test]
    async fn managed_dir_kernel_is_discovered_and_launched()
    -> Result<(), Box<dyn std::error::Error>> {
        let managed = tempfile::tempdir()?;
        let spec = managed.path().join("managed-test");
        std::fs::create_dir_all(&spec)?;
        std::fs::write(
            spec.join("kernel.json"),
            r#"{"argv":["/bin/sh","-c","exit 0"],"display_name":"Managed","language":"python"}"#,
        )?;
        let search = KernelSearch {
            dirs: Vec::new(),
            listed: Vec::new(),
        }
        .with_managed_dir(managed.path().to_path_buf());
        let names: Vec<_> = search.discover().into_iter().map(|k| k.name).collect();
        assert_eq!(names, ["managed-test"]);

        // The kernel process spawns and exits at once: a startup failure, not a missing kernelspec.
        let found = search.spec("managed-test").ok_or("kernelspec not found")?;
        let err = crate::session::Session::start("managed-test", found, &[])
            .await
            .err()
            .ok_or("the kernel should have exited")?;
        assert!(err.to_string().contains("exited during startup"), "{err}");

        // A kernelspec of the same name in a standard directory wins over the managed one.
        let standard = tempfile::tempdir()?;
        write_spec(standard.path(), "managed-test", "Standard");
        let search = KernelSearch {
            dirs: vec![standard.path().to_path_buf()],
            listed: Vec::new(),
        }
        .with_managed_dir(managed.path().to_path_buf());
        assert_eq!(search.discover()[0].display_name, "Standard");
        Ok(())
    }

    #[test]
    fn kernelspec_listing_keeps_each_name_with_its_own_directory() {
        let json = br#"{"kernelspecs":{
            "python3":{"resource_dir":"/opt/homebrew/Cellar/jupyterlab/4.0/libexec/lib/ipykernel/resources","spec":{"argv":["python"],"display_name":"Python 3"}},
            "../evil":{"resource_dir":"/x"},
            "nodir":{}}}"#;
        let listed = parse_kernelspec_list(json);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].name, "python3");
        assert!(listed[0].resource_dir.ends_with("ipykernel/resources"));
        assert_eq!(listed[0].spec["argv"][0], "python");
        assert!(parse_kernelspec_list(b"not json").is_empty());
        assert!(parse_kernelspec_list(br#"{"kernelspecs":[]}"#).is_empty());
    }

    fn fake_jupyter(dir: &Path, script: &str) -> PathBuf {
        use std::os::unix::fs::PermissionsExt;
        let path = dir.join("jupyter");
        std::fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap_or_default();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap_or_default();
        path
    }

    #[test]
    fn jupyter_is_asked_for_dirs_and_failures_are_ignored() {
        let dir = std::env::temp_dir().join(format!("kernbook-jupyter-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap_or_default();
        let ok = fake_jupyter(
            &dir,
            r#"echo '{"kernelspecs":{"python3":{"resource_dir":"/x/res","spec":{}}}}'"#,
        );
        let found = jupyter_specs(Some(&ok));
        let failing = fake_jupyter(&dir, "echo oops >&2; exit 1");
        let broken = jupyter_specs(Some(&failing));
        std::fs::remove_dir_all(&dir).unwrap_or_default();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].resource_dir, PathBuf::from("/x/res"));
        assert!(broken.is_empty());
        // Without `jupyter`, or with a path that cannot run, only the standard directories remain.
        assert!(jupyter_specs(None).is_empty());
        assert!(jupyter_specs(Some(Path::new("/no/such/jupyter"))).is_empty());
    }

    #[test]
    fn a_listed_kernel_without_a_file_is_found_by_name_and_standard_dirs_win() {
        let root = std::env::temp_dir().join(format!("kernbook-listed-{}", std::process::id()));
        let standard = root.join("standard");
        write_spec(&standard, "rust", "Rust (standard)");
        let listed = |name: &str, display: &str| ListedSpec {
            name: name.into(),
            resource_dir: root.join("virtual"),
            spec: serde_json::json!({"display_name": display, "argv": ["python"]}),
        };
        let search = KernelSearch {
            dirs: vec![standard],
            listed: vec![
                listed("python3", "Python 3"),
                listed("rust", "Rust (listed)"),
            ],
        };
        let found = search.discover();
        let python = search.spec("python3");
        let rust = search.spec("rust");
        let escaping = search.spec("../python3");
        std::fs::remove_dir_all(&root).unwrap_or_default();
        let shown: Vec<_> = found.iter().map(|k| k.display_name.as_str()).collect();
        assert_eq!(shown, ["Python 3", "Rust (standard)"]);
        assert_eq!(python.map(|s| s["argv"][0].clone()), Some("python".into()));
        assert_eq!(
            rust.map(|s| s["display_name"].clone()),
            Some("Rust (standard)".into())
        );
        assert!(escaping.is_none());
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
