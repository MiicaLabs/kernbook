//! Live check: real background processes next to a real `evcxr_jupyter` kernel, plus the workspace watcher
//! and the saved `.md`. Ignored by default; run with
//! `cargo test -p kernbook-runtime --no-default-features --test background_integration -- --ignored --nocapture --test-threads=1`.
//! Needs `python3` and `evcxr_jupyter` and a Rust toolchain on `PATH` or in `~/.cargo/bin`.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::HashSet;
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use kernbook_core::markdown::serialize_markdown_notebook;
use kernbook_core::{Cell, ExecutionEvent, NotebookDocument};
use kernbook_runtime::background::{
    BackgroundTaskActor, BackgroundTaskEvent, BackgroundTaskState, Language, Sink, TaskKey,
    TaskSpec,
};
use kernbook_runtime::clock::SystemClock;
use kernbook_runtime::pool::{AcquireRequest, KernelPool, SHUTDOWN_GRACE};
use kernbook_runtime::spawner::JupyterSpawner;
use kernbook_runtime::workspace::{EchoGuard, WorkspaceTreeWatcher};
use tokio::sync::Mutex as AsyncMutex;

/// The kernel and the process table are shared, so the tests run one at a time.
static SERIAL: AsyncMutex<()> = AsyncMutex::const_new(());

type Events = Arc<Mutex<Vec<BackgroundTaskEvent>>>;

fn collecting_sink() -> (Sink, Events) {
    let events: Events = Arc::default();
    let seen = events.clone();
    (Arc::new(move |e| seen.lock().unwrap().push(e)), events)
}

/// Waits up to `limit` for an event matching `pick`, looking at the events from `from` on.
async fn wait_event<T>(
    events: &Events,
    from: usize,
    limit: Duration,
    pick: impl Fn(&BackgroundTaskEvent) -> Option<T>,
) -> Option<T> {
    let deadline = Instant::now() + limit;
    loop {
        if let Some(found) = events.lock().unwrap().iter().skip(from).find_map(&pick) {
            return Some(found);
        }
        if Instant::now() >= deadline {
            return None;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

fn detected_port(e: &BackgroundTaskEvent) -> Option<u16> {
    match e {
        BackgroundTaskEvent::PortDetected { port } => Some(*port),
        _ => None,
    }
}

fn running_pid(actor: &BackgroundTaskActor, key: &TaskKey) -> Option<u32> {
    actor.list().into_iter().find_map(|t| match t.state {
        BackgroundTaskState::Running { pid, .. }
            if t.notebook_path == key.notebook_path && t.cell_id == key.cell_id =>
        {
            Some(pid)
        }
        _ => None,
    })
}

fn log_text(events: &Events) -> String {
    events
        .lock()
        .unwrap()
        .iter()
        .filter_map(|e| match e {
            BackgroundTaskEvent::LogBatch { lines } => Some(lines),
            _ => None,
        })
        .flatten()
        .map(|l| l.text.as_str())
        .collect::<Vec<_>>()
        .join("\n")
}

/// A port nobody listens on right now.
fn free_port() -> u16 {
    TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap()
        .port()
}

fn port_open(port: u16) -> bool {
    TcpStream::connect_timeout(
        &format!("127.0.0.1:{port}").parse().unwrap(),
        Duration::from_millis(500),
    )
    .is_ok()
}

/// True while any process of the group led by `pgid` is alive.
fn group_alive(pgid: u32) -> bool {
    let pgid = i32::try_from(pgid).unwrap();
    // SAFETY: signal 0 only checks that the group exists.
    unsafe { libc::kill(-pgid, 0) == 0 }
}

fn evcxr_pids() -> HashSet<u32> {
    let out = Command::new("pgrep")
        .args(["-f", "evcxr_jupyter"])
        .output()
        .expect("pgrep");
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|l| l.trim().parse().ok())
        .collect()
}

/// A workspace whose `.venv/bin/python` is the host's python3, which is all the Python runner needs.
fn python_workspace() -> tempfile::TempDir {
    let ws = tempfile::tempdir().unwrap();
    let python = Command::new("python3")
        .args(["-c", "import sys; print(sys.executable)"])
        .output()
        .expect("python3");
    let python = PathBuf::from(String::from_utf8(python.stdout).unwrap().trim());
    std::fs::create_dir_all(ws.path().join(".venv/bin")).unwrap();
    std::os::unix::fs::symlink(python, ws.path().join(".venv/bin/python")).unwrap();
    ws
}

fn spec(language: Language, code: String, workspace: &Path) -> TaskSpec {
    TaskSpec {
        language,
        code,
        crates: Vec::new(),
        dependencies: Vec::new(),
        workspace: workspace.to_path_buf(),
        envs: Vec::new(),
        package_env: Vec::new(),
    }
}

fn http_server(port: u16) -> String {
    format!(
        "import http.server, socketserver\n\
         print('serving on 127.0.0.1:{port}', flush=True)\n\
         socketserver.TCPServer.allow_reuse_address = True\n\
         http.server.ThreadingHTTPServer(('127.0.0.1', {port}), http.server.SimpleHTTPRequestHandler).serve_forever()\n"
    )
}

#[tokio::test]
#[ignore = "needs python3 and a real evcxr_jupyter; run on demand"]
async fn background_server_does_not_block_the_notebook_kernel_and_restarts_cleanly() {
    let _serial = SERIAL.lock().await;
    let before = evcxr_pids();
    let ws = python_workspace();
    let actor = BackgroundTaskActor::system(Arc::new(SystemClock), true);
    let key = TaskKey {
        notebook_path: ws.path().join("nb.md").display().to_string(),
        cell_id: "server".into(),
    };
    let port = free_port();
    let (sink, events) = collecting_sink();

    let started = Instant::now();
    actor
        .start(
            key.clone(),
            spec(Language::Python, http_server(port), ws.path()),
            sink,
        )
        .unwrap();
    let detected = wait_event(&events, 0, Duration::from_secs(20), detected_port)
        .await
        .expect("no PortDetected");
    assert_eq!(detected, port);
    let first_pid = running_pid(&actor, &key).expect("the task is not Running");
    println!("port_detected_ms={}", started.elapsed().as_millis());
    assert!(port_open(port));

    // A regular notebook cell on the real Rust kernel queries the server while the task keeps running.
    let pool = KernelPool::new(JupyterSpawner::new(None), Arc::new(SystemClock), false);
    let kernel = pool
        .acquire(AcquireRequest {
            language: "rust".into(),
            notebook_id: "background-integration".into(),
            env: Vec::new(),
            extra_env: Vec::new(),
        })
        .await
        .unwrap();
    let cell = format!(
        "use std::io::{{Read, Write}};\n\
         let mut s = std::net::TcpStream::connect(\"127.0.0.1:{port}\").unwrap();\n\
         s.write_all(b\"GET / HTTP/1.0\\r\\n\\r\\n\").unwrap();\n\
         let mut body = String::new();\n\
         s.read_to_string(&mut body).unwrap();\n\
         body.lines().next().unwrap().to_string()"
    );
    let mut cell_events = Vec::new();
    let cell_started = Instant::now();
    kernel
        .execute(&cell, |e| cell_events.push(e))
        .await
        .expect("execute");
    println!(
        "notebook_cell_while_task_runs_ms={}",
        cell_started.elapsed().as_millis()
    );
    assert!(
        !cell_events
            .iter()
            .any(|e| matches!(e, ExecutionEvent::Error { .. })),
        "the notebook cell failed: {cell_events:?}"
    );
    let reply = cell_events
        .iter()
        .find_map(|e| match e {
            ExecutionEvent::ExecuteResult { data, .. } => data["text/plain"].as_str(),
            _ => None,
        })
        .expect("no result");
    assert!(reply.contains("HTTP/1.0 200"), "reply: {reply}");
    assert_eq!(running_pid(&actor, &key), Some(first_pid));

    // Restart on the same port: the old group is gone before the new one binds.
    let (sink, events2) = collecting_sink();
    let restarted = Instant::now();
    actor
        .restart(
            key.clone(),
            spec(Language::Python, http_server(port), ws.path()),
            sink,
        )
        .await
        .unwrap();
    assert!(!group_alive(first_pid), "the old process group survived");
    let again = wait_event(&events2, 0, Duration::from_secs(20), detected_port)
        .await
        .expect("no PortDetected after the restart");
    println!("restart_to_port_ms={}", restarted.elapsed().as_millis());
    assert_eq!(again, port);
    let second_pid = running_pid(&actor, &key).expect("not Running after the restart");
    assert_ne!(second_pid, first_pid);
    let logs = format!("{}\n{}", log_text(&events), log_text(&events2)).to_lowercase();
    assert!(
        !logs.contains("address already in use") && !logs.contains("eaddrinuse"),
        "bind error after the restart: {logs}"
    );

    let stopped = Instant::now();
    actor.stop(&key).await;
    println!("stop_ms={}", stopped.elapsed().as_millis());
    assert!(!group_alive(second_pid), "a child survived the stop");
    assert!(!port_open(port), "the port is still bound after the stop");
    assert!(
        actor.list().is_empty(),
        "task still listed: {:?}",
        actor.list()
    );

    pool.shutdown(SHUTDOWN_GRACE).await;
    tokio::time::sleep(Duration::from_secs(2)).await;
    let left: Vec<_> = evcxr_pids().difference(&before).copied().collect();
    assert!(left.is_empty(), "evcxr_jupyter left: {left:?}");
}

#[tokio::test]
#[ignore = "builds a micro-crate with cargo; run on demand"]
async fn rust_background_listener_reports_its_port_and_stops_without_survivors() {
    let _serial = SERIAL.lock().await;
    let ws = tempfile::tempdir().unwrap();
    let actor = BackgroundTaskActor::system(Arc::new(SystemClock), true);
    let key = TaskKey {
        notebook_path: ws.path().join("nb.md").display().to_string(),
        cell_id: "rust-listener".into(),
    };
    let (sink, events) = collecting_sink();
    let code = "let l = std::net::TcpListener::bind(\"127.0.0.1:0\").unwrap();\n\
                println!(\"listening on {}\", l.local_addr().unwrap());\n\
                loop { let _ = l.accept(); }"
        .to_string();
    let started = Instant::now();
    actor
        .start(key.clone(), spec(Language::Rust, code, ws.path()), sink)
        .unwrap();
    let port = wait_event(&events, 0, Duration::from_secs(120), detected_port)
        .await
        .expect("no PortDetected from the Rust task");
    println!("rust_build_and_port_ms={}", started.elapsed().as_millis());
    let pid = running_pid(&actor, &key).expect("not Running");
    assert!(port_open(port));

    actor.stop(&key).await;
    assert!(!group_alive(pid), "a child survived the stop");
    assert!(!port_open(port));
}

#[tokio::test]
#[ignore = "needs python3; run on demand"]
async fn saved_markdown_carries_no_task_state_and_the_watcher_ignores_the_apps_own_writes() {
    let _serial = SERIAL.lock().await;
    let ws = python_workspace();
    let root = std::fs::canonicalize(ws.path()).unwrap();
    let actor = BackgroundTaskActor::system(Arc::new(SystemClock), true);
    let key = TaskKey {
        notebook_path: root.join("nb.md").display().to_string(),
        cell_id: "server".into(),
    };
    let port = free_port();
    let (sink, events) = collecting_sink();
    actor
        .start(
            key.clone(),
            spec(Language::Python, http_server(port), &root),
            sink,
        )
        .unwrap();
    wait_event(&events, 0, Duration::from_secs(20), detected_port)
        .await
        .expect("no PortDetected");
    let pid = running_pid(&actor, &key).unwrap();
    let _ = port_open(port);
    assert!(
        wait_event(&events, 0, Duration::from_secs(5), |e| match e {
            BackgroundTaskEvent::LogBatch { lines } => lines
                .iter()
                .any(|l| l.text.contains("serving"))
                .then_some(()),
            _ => None,
        })
        .await
        .is_some()
    );

    // The save: a pinned background cell with the task running serialises to its source alone.
    let doc = NotebookDocument {
        path: key.notebook_path.clone(),
        default_kernel: "rust".into(),
        crates: Vec::new(),
        dependencies: Vec::new(),
        cells: vec![
            Cell::Markdown {
                id: "m".into(),
                source: "# Title".into(),
            },
            Cell::Code {
                id: "server".into(),
                language: "python".into(),
                source: "print('hello')".into(),
                execution_count: Some(7),
                pin: Some(kernbook_core::PinMode::Background),
                readonly: false,
            },
        ],
    };
    let saved = serialize_markdown_notebook(&doc);
    println!("--- saved .md ---\n{saved}---");
    let logs = log_text(&events);
    assert!(!logs.is_empty());
    for line in logs.lines() {
        assert!(
            !saved.contains(line),
            "a log line leaked into the .md: {line}"
        );
    }
    assert!(!saved.contains(&pid.to_string()), "the pid leaked");
    assert!(!saved.contains(&port.to_string()), "the port leaked");
    for forbidden in [
        "output",
        "Running",
        "\"state\"",
        "execution_count",
        "<div",
        "{\"",
    ] {
        assert!(!saved.contains(forbidden), "`{forbidden}` in the .md");
    }
    assert!(saved.contains("```python"));
    assert!(saved.contains("pinned background"));

    // The watcher: an outside file is reported once; the app's own write is not reported at all.
    let emitted = Arc::new(AtomicUsize::new(0));
    let counter = emitted.clone();
    let guard = Arc::new(EchoGuard::default());
    let _watcher = WorkspaceTreeWatcher::start(
        &root,
        move || {
            counter.fetch_add(1, Ordering::SeqCst);
        },
        guard.clone(),
    )
    .unwrap();
    tokio::time::sleep(Duration::from_millis(500)).await;

    std::fs::write(root.join("external.md"), "# outside\n").unwrap();
    let deadline = Instant::now() + Duration::from_secs(3);
    while emitted.load(Ordering::SeqCst) == 0 && Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(
        emitted.load(Ordering::SeqCst),
        1,
        "external create not reported once"
    );

    tokio::time::sleep(Duration::from_millis(1200)).await;
    let own = root.join("nb.md");
    guard.record(&own);
    std::fs::write(&own, &saved).unwrap();
    tokio::time::sleep(Duration::from_millis(1500)).await;
    assert_eq!(
        emitted.load(Ordering::SeqCst),
        1,
        "the app's own write came back as a change (loop)"
    );
    assert_eq!(std::fs::read_to_string(&own).unwrap(), saved);

    actor.stop(&key).await;
    assert!(!group_alive(pid));
}

#[tokio::test]
#[ignore = "needs python3; run on demand"]
async fn closing_a_notebook_and_shutting_down_stop_real_tasks_and_free_their_ports() {
    let _serial = SERIAL.lock().await;
    let ws = python_workspace();
    let actor = BackgroundTaskActor::system(Arc::new(SystemClock), true);
    let notebook = ws.path().join("nb.md").display().to_string();
    let mut running = Vec::new();
    for cell_id in ["a", "b"] {
        let key = TaskKey {
            notebook_path: notebook.clone(),
            cell_id: cell_id.into(),
        };
        let port = free_port();
        let (sink, events) = collecting_sink();
        actor
            .start(
                key.clone(),
                spec(Language::Python, http_server(port), ws.path()),
                sink,
            )
            .unwrap();
        wait_event(&events, 0, Duration::from_secs(20), detected_port)
            .await
            .expect("no PortDetected");
        running.push((running_pid(&actor, &key).unwrap(), port, key));
    }

    // Closing the notebook stops every task of that notebook.
    let closed = Instant::now();
    actor.stop_notebook_tasks(&notebook).await;
    println!("close_notebook_ms={}", closed.elapsed().as_millis());
    for (pid, port, _) in &running {
        assert!(
            !group_alive(*pid) && !port_open(*port),
            "task {pid} survived"
        );
    }

    // A task of another notebook is stopped by the app exit.
    let key = TaskKey {
        notebook_path: ws.path().join("other.md").display().to_string(),
        cell_id: "c".into(),
    };
    let port = free_port();
    let (sink, events) = collecting_sink();
    actor
        .start(
            key.clone(),
            spec(Language::Python, http_server(port), ws.path()),
            sink,
        )
        .unwrap();
    wait_event(&events, 0, Duration::from_secs(20), detected_port)
        .await
        .expect("no PortDetected");
    let pid = running_pid(&actor, &key).unwrap();
    let exit = Instant::now();
    assert!(
        actor.shutdown_all(Duration::from_secs(5)).await,
        "shutdown_all ran out of time"
    );
    println!("shutdown_all_ms={}", exit.elapsed().as_millis());
    assert!(!group_alive(pid) && !port_open(port));
}
