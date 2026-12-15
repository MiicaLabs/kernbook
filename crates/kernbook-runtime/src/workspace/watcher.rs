use super::is_noise;
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

const DEBOUNCE: Duration = Duration::from_millis(200);
const ECHO_WINDOW: Duration = Duration::from_millis(500);

/// Remembers the paths the app wrote a moment ago so the watcher does not report them back as outside changes.
pub struct EchoGuard {
    window: Duration,
    recent: Mutex<HashMap<PathBuf, Instant>>,
}

impl Default for EchoGuard {
    fn default() -> Self {
        Self::with_window(ECHO_WINDOW)
    }
}

impl EchoGuard {
    pub fn with_window(window: Duration) -> Self {
        Self {
            window,
            recent: Mutex::default(),
        }
    }

    /// Marks `path`, and the folder holding it (whose modification time changes too), as written by the app.
    pub fn record(&self, path: &Path) {
        let now = Instant::now();
        let mut recent = self.recent.lock().unwrap_or_else(|e| e.into_inner());
        recent.retain(|_, at| now.duration_since(*at) < self.window);
        for p in std::iter::once(path).chain(path.parent()) {
            recent.insert(p.to_path_buf(), now);
        }
    }

    pub fn suppresses(&self, path: &Path) -> bool {
        let recent = self.recent.lock().unwrap_or_else(|e| e.into_inner());
        recent
            .get(path)
            .is_some_and(|at| at.elapsed() < self.window)
    }
}

/// The guard shared by the file commands, the notebook save and the watcher.
pub fn shared_echo_guard() -> Arc<EchoGuard> {
    static GUARD: OnceLock<Arc<EchoGuard>> = OnceLock::new();
    Arc::clone(GUARD.get_or_init(Arc::default))
}

/// A change counts when it is inside the root, outside noise folders and not an echo of the app's own write.
fn is_external_change(root: &Path, path: &Path, guard: &EchoGuard) -> bool {
    let Ok(rel) = path.strip_prefix(root) else {
        return false;
    };
    !rel.components()
        .any(|c| is_noise(&c.as_os_str().to_string_lossy()))
        && !guard.suppresses(path)
}

/// Calls `emit` once per burst, after `window` without a new signal. Returns, without a final call, when the
/// sending side is dropped: a replaced watcher must not report anymore.
fn debounce(rx: &Receiver<()>, window: Duration, mut emit: impl FnMut()) {
    while rx.recv().is_ok() {
        loop {
            match rx.recv_timeout(window) {
                Ok(()) => {}
                Err(RecvTimeoutError::Timeout) => break emit(),
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }
}

/// Recursive watch on the workspace root. Dropping it stops the watch and its debounce thread.
pub struct WorkspaceTreeWatcher {
    _watcher: RecommendedWatcher,
}

impl WorkspaceTreeWatcher {
    pub fn start(
        root: &Path,
        emit: impl FnMut() + Send + 'static,
        guard: Arc<EchoGuard>,
    ) -> notify::Result<Self> {
        let root = std::fs::canonicalize(root)?;
        let (tx, rx) = mpsc::channel();
        let watched = root.clone();
        let mut watcher =
            notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
                if let Ok(event) = event
                    && !event.kind.is_access()
                    && event
                        .paths
                        .iter()
                        .any(|p| is_external_change(&watched, p, &guard))
                {
                    // The receiver only goes away with the watcher.
                    let _ = tx.send(());
                }
            })?;
        watcher.watch(&root, RecursiveMode::Recursive)?;
        std::thread::spawn(move || debounce(&rx, DEBOUNCE, emit));
        Ok(Self { _watcher: watcher })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn noise_and_echoes_are_not_external_changes() {
        let root = Path::new("/ws");
        let guard = EchoGuard::with_window(Duration::from_millis(80));
        let changed = |p: &str| is_external_change(root, Path::new(p), &guard);
        assert!(changed("/ws/a.md"));
        assert!(changed("/ws/docs/a.md"));
        for p in [
            "/ws/.git/HEAD",
            "/ws/target/x",
            "/ws/node_modules/a/b.md",
            "/ws/.venv/x",
            "/ws/.DS_Store",
        ] {
            assert!(!changed(p), "{p}");
        }
        assert!(!changed("/other/a.md"));

        guard.record(Path::new("/ws/docs/a.md"));
        assert!(!changed("/ws/docs/a.md"));
        assert!(!changed("/ws/docs"), "the parent folder echoes too");
        assert!(changed("/ws/docs/b.md"));
        std::thread::sleep(Duration::from_millis(120));
        assert!(changed("/ws/docs/a.md"), "the echo window expires");
    }

    fn wait_for(calls: &AtomicUsize, expected: usize) -> bool {
        (0..40).any(|_| {
            std::thread::sleep(Duration::from_millis(100));
            calls.load(Ordering::SeqCst) >= expected
        })
    }

    #[test]
    fn app_writes_are_silent_and_external_edits_are_reported() {
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let guard = Arc::new(EchoGuard::default());
        let calls = Arc::new(AtomicUsize::new(0));
        let counter = Arc::clone(&calls);
        let _watcher = WorkspaceTreeWatcher::start(
            &root,
            move || {
                counter.fetch_add(1, Ordering::SeqCst);
            },
            Arc::clone(&guard),
        )
        .unwrap();

        // The app's own write, and noise, stay silent.
        std::fs::create_dir(root.join(".git")).unwrap();
        std::fs::write(root.join(".git/HEAD"), "x").unwrap();
        guard.record(&root.join("own.md"));
        guard.record(&root);
        std::fs::write(root.join("own.md"), "# own").unwrap();
        std::thread::sleep(Duration::from_millis(900));
        assert_eq!(calls.load(Ordering::SeqCst), 0);

        // An outside edit, even in a subfolder, is reported.
        std::fs::create_dir(root.join("sub")).unwrap();
        std::thread::sleep(Duration::from_millis(100));
        std::fs::write(root.join("sub/ext.md"), "# ext").unwrap();
        assert!(wait_for(&calls, 1));
    }
}
