//! Watches the workspace folder so the sidebar follows `.md` files created, renamed or deleted outside the app.

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::path::Path;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::time::Duration;

/// Event the webview listens to; it carries no payload, the UI lists the folder again.
pub const WORKSPACE_FILES_CHANGED: &str = "workspace-files-changed";

const DEBOUNCE: Duration = Duration::from_millis(250);

/// The sidebar lists the visible `.md` files directly inside the folder. Anything deeper (`.git`, `.kernbook`,
/// `target`, `node_modules`, any subfolder) and hidden files (editor swap and lock files) never show up in it.
fn is_listed_notebook(root: &Path, path: &Path) -> bool {
    let Ok(rel) = path.strip_prefix(root) else {
        return false;
    };
    let mut parts = rel.components();
    let (Some(name), None) = (parts.next(), parts.next()) else {
        return false;
    };
    let name = name.as_os_str().to_string_lossy();
    !name.starts_with('.') && rel.extension().is_some_and(|e| e == "md")
}

/// Calls `emit` once per burst of signals, after `window` passes without a new one. Returns, without a final
/// call, when the sending side is dropped: a watcher that was replaced must not report anymore.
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

/// Dropping it stops the file system watch and ends its debounce thread.
pub struct WorkspaceWatcher {
    _watcher: RecommendedWatcher,
}

impl WorkspaceWatcher {
    pub fn start(dir: &Path, on_change: impl FnMut() + Send + 'static) -> notify::Result<Self> {
        let (tx, rx) = mpsc::channel();
        let root = dir.to_path_buf();
        let mut watcher =
            notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
                if let Ok(event) = event
                    && !event.kind.is_access()
                    && event.paths.iter().any(|p| is_listed_notebook(&root, p))
                {
                    // The receiver only goes away with the watcher.
                    let _ = tx.send(());
                }
            })?;
        watcher.watch(dir, RecursiveMode::NonRecursive)?;
        std::thread::spawn(move || debounce(&rx, DEBOUNCE, on_change));
        Ok(Self { _watcher: watcher })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[test]
    fn only_visible_markdown_files_directly_in_the_folder_are_listed() {
        let root = Path::new("/ws");
        let listed = |p: &str| is_listed_notebook(root, &PathBuf::from(p));
        assert!(listed("/ws/a.md"));
        assert!(!listed("/ws/a.txt"));
        assert!(!listed("/ws/.a.md.swp"));
        assert!(!listed("/ws/.#a.md"));
        assert!(!listed("/ws/a.md~"));
        for dir in [".git", ".kernbook", "target", "node_modules", "docs"] {
            assert!(!listed(&format!("/ws/{dir}/a.md")), "{dir}");
        }
        assert!(!listed("/other/a.md"));
    }

    #[test]
    fn a_burst_gives_one_call_and_a_dropped_sender_gives_none() {
        let (tx, rx) = mpsc::channel();
        let calls = Arc::new(AtomicUsize::new(0));
        let counter = Arc::clone(&calls);
        let thread = std::thread::spawn(move || {
            debounce(&rx, Duration::from_millis(50), || {
                counter.fetch_add(1, Ordering::SeqCst);
            });
        });
        for _ in 0..5 {
            tx.send(()).unwrap();
            std::thread::sleep(Duration::from_millis(10));
        }
        std::thread::sleep(Duration::from_millis(200));
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        tx.send(()).unwrap();
        drop(tx);
        thread.join().unwrap();
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }

    fn wait_for(calls: &AtomicUsize, expected: usize) -> bool {
        (0..40).any(|_| {
            std::thread::sleep(Duration::from_millis(100));
            calls.load(Ordering::SeqCst) >= expected
        })
    }

    #[test]
    fn reports_external_files_until_it_is_dropped() {
        let dir = tempfile::tempdir().unwrap();
        let root = std::fs::canonicalize(dir.path()).unwrap();
        let calls = Arc::new(AtomicUsize::new(0));
        let counter = Arc::clone(&calls);
        let watcher = WorkspaceWatcher::start(&root, move || {
            counter.fetch_add(1, Ordering::SeqCst);
        })
        .unwrap();

        std::fs::create_dir(root.join(".git")).unwrap();
        std::fs::write(root.join("notes.txt"), "x").unwrap();
        std::thread::sleep(Duration::from_millis(600));
        assert_eq!(calls.load(Ordering::SeqCst), 0);

        std::fs::write(root.join("a.md"), "# a").unwrap();
        assert!(wait_for(&calls, 1));

        drop(watcher);
        let seen = calls.load(Ordering::SeqCst);
        std::fs::write(root.join("b.md"), "# b").unwrap();
        std::thread::sleep(Duration::from_millis(800));
        assert_eq!(calls.load(Ordering::SeqCst), seen);
    }
}
