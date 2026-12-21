//! Live check: the Deno (`deno jupyter`) and Go (`gonb`) kernels, and Deno and Go background tasks, as real
//! processes. Ignored by default; run with
//! `cargo test -p kernbook-runtime --test deno_go_integration -- --ignored --test-threads=1 --nocapture`.
//! Needs `deno` (1.37 or newer), `go`, and `gonb`, `goimports` and `gopls` on `PATH` or in `~/go/bin`.
//! Kernel processes are told apart by the connection file in their command line, background processes by the
//! `kernbook-bg-` scratch folder in theirs, so a Deno or Go process the developer runs elsewhere is never judged.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::HashSet;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use kernbook_core::{ExecutionEvent, StreamKind};
use kernbook_runtime::background::{
    BackgroundError, BackgroundTaskActor, BackgroundTaskEvent, BackgroundTaskState, Language, Sink,
    TaskKey, TaskSpec,
};
use kernbook_runtime::clock::SystemClock;
use kernbook_runtime::session::Session;
use kernbook_runtime::{deno, go};
use tokio::sync::Mutex as AsyncMutex;

/// The process table and the temp folder are shared, so the tests run one at a time.
static SERIAL: AsyncMutex<()> = AsyncMutex::const_new(());

/// A value only the test knows; it must reach the program's environment and nothing else.
const SECRET: &str = "kb-live-secret-7f3a9c1e5d";

type Events = Arc<Mutex<Vec<(Instant, BackgroundTaskEvent)>>>;

fn collecting_sink() -> (Sink, Events) {
    let events: Events = Arc::default();
    let seen = events.clone();
    (
        Arc::new(move |e| seen.lock().unwrap().push((Instant::now(), e))),
        events,
    )
}

/// Waits up to `limit` for an event matching `pick`, and returns it with the time it arrived.
async fn wait_event<T>(
    events: &Events,
    limit: Duration,
    pick: impl Fn(&BackgroundTaskEvent) -> Option<T>,
) -> Option<(Instant, T)> {
    let deadline = Instant::now() + limit;
    loop {
        if let Some(found) = events
            .lock()
            .unwrap()
            .iter()
            .find_map(|(at, e)| pick(e).map(|v| (*at, v)))
        {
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

fn state_reached(events: &Events, wanted: fn(&BackgroundTaskState) -> bool) -> Option<Instant> {
    events.lock().unwrap().iter().find_map(|(at, e)| match e {
        BackgroundTaskEvent::StateChanged { state } if wanted(state) => Some(*at),
        _ => None,
    })
}

/// The states the task went through, without repeats.
fn state_names(events: &Events) -> Vec<&'static str> {
    let mut names: Vec<&'static str> = events
        .lock()
        .unwrap()
        .iter()
        .filter_map(|(_, e)| match e {
            BackgroundTaskEvent::StateChanged { state } => Some(match state {
                BackgroundTaskState::Building => "Building",
                BackgroundTaskState::Starting => "Starting",
                BackgroundTaskState::Running { .. } => "Running",
                BackgroundTaskState::Failed { .. } => "Failed",
                _ => "Other",
            }),
            _ => None,
        })
        .collect();
    names.dedup();
    names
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
        .filter_map(|(_, e)| match e {
            BackgroundTaskEvent::LogBatch { lines } => Some(lines),
            _ => None,
        })
        .flatten()
        .map(|l| l.text.as_str())
        .collect::<Vec<_>>()
        .join("\n")
}

/// Waits up to 10 s for the task's output to contain `text`: log lines reach the sink in batches, after the port.
async fn wait_log(events: &Events, text: &str) {
    let deadline = Instant::now() + Duration::from_secs(10);
    while !log_text(events).contains(text) {
        assert!(
            Instant::now() < deadline,
            "`{text}` never logged: {}",
            log_text(events)
        );
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

/// The background runners' scratch and build folders in the temp folder.
fn scratch_folders() -> HashSet<String> {
    std::fs::read_dir(std::env::temp_dir())
        .unwrap()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|name| name.starts_with("kernbook-bg-"))
        .collect()
}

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

fn pid_alive(pid: u32) -> bool {
    // SAFETY: signal 0 only checks that the process exists.
    unsafe { libc::kill(i32::try_from(pid).unwrap(), 0) == 0 }
}

/// Every process as `(pid, ppid, command line)`.
fn process_table() -> Vec<(u32, u32, String)> {
    let out = Command::new("ps")
        .args(["-axww", "-o", "pid=,ppid=,command="])
        .output()
        .expect("ps");
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let pid = fields.next()?.parse().ok()?;
            let ppid = fields.next()?.parse().ok()?;
            let command = line.trim_start().splitn(3, char::is_whitespace).nth(2)?;
            Some((pid, ppid, command.trim().to_owned()))
        })
        .collect()
}

/// Pids whose command line contains every one of `needles`.
fn pids_matching(needles: &[&str]) -> HashSet<u32> {
    process_table()
        .into_iter()
        .filter(|(_, _, cmd)| needles.iter().all(|n| cmd.contains(n)))
        .map(|(pid, _, _)| pid)
        .collect()
}

/// `root` and everything below it.
fn tree_of(root: u32) -> Vec<u32> {
    let table = process_table();
    let mut found = vec![root];
    let mut next = 0;
    while let Some(&parent) = found.get(next) {
        found.extend(
            table
                .iter()
                .filter(|(_, p, _)| *p == parent)
                .map(|(c, _, _)| *c),
        );
        next += 1;
    }
    found
}

/// Waits up to `grace` for every pid to exit; returns the ones still alive.
async fn survivors(pids: &[u32], grace: Duration) -> Vec<u32> {
    let deadline = Instant::now() + grace;
    loop {
        let alive: Vec<u32> = pids.iter().copied().filter(|p| pid_alive(*p)).collect();
        if alive.is_empty() || Instant::now() >= deadline {
            return alive;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

/// The kernel `name` that `before` did not have yet: matched by its connection file, which is the
/// `kernbook-<uuid>.json` in its command line.
fn new_kernel_pid(program: &str, before: &HashSet<u32>) -> u32 {
    pids_matching(&[program, "kernbook-", ".json"])
        .difference(before)
        .copied()
        .next()
        .unwrap_or_else(|| panic!("no new {program} kernel in the process table"))
}

fn task_key(notebook: &Path, cell: &str) -> TaskKey {
    TaskKey {
        notebook_path: notebook.join("nb.md").display().to_string(),
        cell_id: cell.into(),
    }
}

fn spec(language: Language, code: &str, workspace: &Path, secret: bool) -> TaskSpec {
    TaskSpec {
        language,
        code: code.into(),
        crates: Vec::new(),
        dependencies: Vec::new(),
        workspace: workspace.to_path_buf(),
        envs: if secret {
            vec![("KB_SECRET".into(), SECRET.into())]
        } else {
            Vec::new()
        },
        package_env: Vec::new(),
    }
}

/// Runs one cell and returns its events.
async fn run(session: &Session, code: &str) -> Vec<ExecutionEvent> {
    let mut events = Vec::new();
    session.execute(code, |e| events.push(e)).await.unwrap();
    events
}

fn result_has(events: &[ExecutionEvent], text: &str) -> bool {
    events.iter().any(|e| {
        matches!(e, ExecutionEvent::ExecuteResult { data, .. }
            if data["text/plain"].as_str().is_some_and(|t| t.contains(text)))
    })
}

fn stdout_has(events: &[ExecutionEvent], text: &str) -> bool {
    events.iter().any(|e| {
        matches!(e, ExecutionEvent::Stream { stream: StreamKind::Stdout, text: t } if t.contains(text))
    })
}

fn interrupted(events: &[ExecutionEvent]) -> bool {
    events
        .iter()
        .any(|e| matches!(e, ExecutionEvent::Error { ename, .. } if ename == "KeyboardInterrupt"))
}

/// Runs `code` and interrupts it after `after`; returns the cell's events and the process tree of
/// `kernel_pid` seen just before the interrupt.
async fn run_then_interrupt(
    session: &Session,
    code: &str,
    after: Duration,
    kernel_pid: u32,
) -> (Vec<ExecutionEvent>, Vec<u32>) {
    let mut events = Vec::new();
    let mut tree = Vec::new();
    let busy = session.execute(code, |e| events.push(e));
    let interrupter = async {
        tokio::time::sleep(after).await;
        tree = tree_of(kernel_pid);
        session.interrupt().await
    };
    let (executed, interrupt) = tokio::join!(busy, interrupter);
    executed.unwrap();
    interrupt.unwrap();
    (events, tree)
}

/// Raw HTTP/1.0 GET; returns the whole response.
fn http_get(port: u16) -> String {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    stream.write_all(b"GET / HTTP/1.0\r\n\r\n").unwrap();
    let mut body = String::new();
    stream.read_to_string(&mut body).unwrap();
    body
}

/// Every file under `dir` that contains `needle`, read as bytes (a compiled binary counts).
fn files_containing(dir: &Path, needle: &str, hits: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else { continue };
        if meta.is_dir() {
            files_containing(&path, needle, hits);
        } else if meta.is_file()
            && meta.len() < 256 << 20
            && std::fs::read(&path)
                .is_ok_and(|bytes| bytes.windows(needle.len()).any(|w| w == needle.as_bytes()))
        {
            hits.push(path);
        }
    }
}

/// No scratch or build folder of the background runners, and no workspace file, holds the secret, and no
/// process carries it in its arguments.
fn assert_secret_only_in_environment(workspace: &Path) {
    let mut hits = Vec::new();
    for entry in std::fs::read_dir(std::env::temp_dir()).unwrap().flatten() {
        if entry
            .file_name()
            .to_string_lossy()
            .starts_with("kernbook-bg-")
        {
            files_containing(&entry.path(), SECRET, &mut hits);
        }
    }
    files_containing(workspace, SECRET, &mut hits);
    assert!(hits.is_empty(), "the secret was written to {hits:?}");
    assert!(
        pids_matching(&[SECRET]).is_empty(),
        "the secret is in a command line"
    );
}

/// Runs a cell on a Deno kernel that fetches `port`; returns the response text.
async fn deno_fetch(session: &Session, port: u16) -> String {
    let events = run(
        session,
        &format!("await (await fetch('http://127.0.0.1:{port}/')).text()"),
    )
    .await;
    assert!(
        !events
            .iter()
            .any(|e| matches!(e, ExecutionEvent::Error { .. })),
        "the fetch cell failed: {events:?}"
    );
    events
        .iter()
        .find_map(|e| match e {
            ExecutionEvent::ExecuteResult { data, .. } => data["text/plain"].as_str(),
            _ => None,
        })
        .expect("the fetch cell returned nothing")
        .to_owned()
}

#[tokio::test]
#[ignore = "needs deno 1.37 or newer"]
async fn deno_kernel_runs_ts_keeps_state_shows_rich_output_and_interrupts() {
    let _serial = SERIAL.lock().await;
    let before = pids_matching(&["deno", "jupyter", "kernbook-"]);

    let started = Instant::now();
    let session = Session::start(
        deno::KERNEL,
        deno::kernelspec().expect("deno is missing"),
        &[],
    )
    .await
    .unwrap();
    println!("deno_kernel_ready_ms={}", started.elapsed().as_millis());
    let kernel = new_kernel_pid("deno", &before);

    let first = Instant::now();
    let events = run(&session, "const x: number = 21 * 2; x").await;
    println!("deno_first_cell_ms={}", first.elapsed().as_millis());
    assert!(result_has(&events, "42"), "{events:?}");

    let events = run(&session, "x + 1").await;
    assert!(result_has(&events, "43"), "state lost: {events:?}");

    let events = run(
        &session,
        r#"Deno.jupyter.display({"text/html": "<b>hi</b>"}, {raw: true})"#,
    )
    .await;
    assert!(
        events.iter().any(|e| matches!(
            e, ExecutionEvent::RichOutput { mime, data, .. } if mime == "text/html" && data.contains("<b>hi</b>")
        )),
        "no rich output: {events:?}"
    );

    let (events, tree) = run_then_interrupt(
        &session,
        "while (true) {}",
        Duration::from_millis(1500),
        kernel,
    )
    .await;
    assert!(
        interrupted(&events),
        "not reported as interrupted: {events:?}"
    );
    assert!(session.is_alive().await, "the interrupt killed the kernel");
    assert!(
        result_has(&run(&session, "x").await, "42"),
        "state lost after the interrupt"
    );

    session.stop().await;
    let left = survivors(&tree, Duration::from_secs(5)).await;
    assert!(left.is_empty(), "deno processes left: {left:?}");
    let left: Vec<u32> = pids_matching(&["deno", "jupyter", "kernbook-"])
        .difference(&before)
        .copied()
        .collect();
    assert!(left.is_empty(), "deno kernels left: {left:?}");
}

#[tokio::test]
#[ignore = "needs go, gonb, goimports and gopls"]
async fn gonb_kernel_runs_statements_keeps_state_and_leaves_no_process() {
    let _serial = SERIAL.lock().await;
    let gonb_before = pids_matching(&["gonb", "--kernel", "kernbook-"]);
    let cells_before = pids_matching(&["/gonb_"]);

    let started = Instant::now();
    let session = Session::start(go::KERNEL, go::kernelspec().expect("gonb is missing"), &[])
        .await
        .unwrap();
    println!("gonb_kernel_ready_ms={}", started.elapsed().as_millis());
    let kernel = new_kernel_pid("gonb", &gonb_before);

    let first = Instant::now();
    run(&session, "var x = 21*2").await;
    let events = run(&session, "import \"fmt\"\n%%\nfmt.Println(x)").await;
    println!("gonb_declare_and_print_ms={}", first.elapsed().as_millis());
    assert!(stdout_has(&events, "42"), "{events:?}");

    let events = run(&session, "%%\nfmt.Println(x + 1)").await;
    assert!(stdout_has(&events, "43"), "state lost: {events:?}");

    // A busy cell binary and gopls are alive while the interrupt lands.
    let (events, mut tree) =
        run_then_interrupt(&session, "%%\nfor {}", Duration::from_secs(4), kernel).await;
    assert!(
        interrupted(&events),
        "not reported as interrupted: {events:?}"
    );
    assert!(
        tree.len() >= 3,
        "expected gonb, gopls and a cell binary: {tree:?}"
    );
    assert!(session.is_alive().await, "the interrupt killed the kernel");
    assert!(
        stdout_has(&run(&session, "%%\nfmt.Println(x)").await, "42"),
        "state lost after the interrupt"
    );

    session.stop().await;
    let left = survivors(&tree, Duration::from_secs(5)).await;
    assert!(left.is_empty(), "gonb tree left running: {left:?}");

    // A hard kill while a cell is busy: kill_group must take gopls and the cell binary down as well.
    let session = Session::start(go::KERNEL, go::kernelspec().unwrap(), &[])
        .await
        .unwrap();
    let kernel = new_kernel_pid("gonb", &gonb_before);
    run(&session, "var y = 1").await;
    let busy = async { session.execute("%%\nfor {}", |_| {}).await };
    let killer = async {
        tokio::time::sleep(Duration::from_secs(4)).await;
        tree = tree_of(kernel);
        session.kill_group();
    };
    let (_, ()) = tokio::join!(busy, killer);
    assert!(
        tree.len() >= 3,
        "expected gonb, gopls and a cell binary: {tree:?}"
    );
    // gonb stays a zombie until stop waits for it, so only what is below it is judged here.
    let left = survivors(&tree[1..], Duration::from_secs(5)).await;
    assert!(left.is_empty(), "left after kill_group: {left:?}");
    session.stop().await;

    let left: Vec<u32> = pids_matching(&["gonb", "--kernel", "kernbook-"])
        .difference(&gonb_before)
        .copied()
        .chain(
            pids_matching(&["/gonb_"])
                .difference(&cells_before)
                .copied(),
        )
        .collect();
    assert!(
        left.is_empty(),
        "gonb kernels or cell binaries left: {left:?}"
    );
}

#[tokio::test]
#[ignore = "needs deno 1.37 or newer"]
async fn deno_background_server_is_reachable_restarts_cleanly_and_leaves_nothing() {
    let _serial = SERIAL.lock().await;
    let before = pids_matching(&["kernbook-bg-"]);
    let ws = tempfile::tempdir().unwrap();
    let actor = BackgroundTaskActor::system(Arc::new(SystemClock), true);
    let key = task_key(ws.path(), "deno-server");
    let (sink, events) = collecting_sink();

    let server = |port: u16| {
        format!(
            "console.log('secret_len=' + (Deno.env.get('KB_SECRET') ?? '').length);\n\
             Deno.serve({{ port: {port}, hostname: '127.0.0.1' }}, () => new Response('hello from deno'));"
        )
    };
    let started = Instant::now();
    actor
        .start(
            key.clone(),
            spec(Language::TypeScript, &server(0), ws.path(), true),
            sink,
        )
        .unwrap();
    let (at, port) = wait_event(&events, Duration::from_secs(60), detected_port)
        .await
        .expect("no PortDetected from the Deno server");
    println!("deno_task_port_detected_ms={}", (at - started).as_millis());
    let first_pid = running_pid(&actor, &key).expect("the task is not Running");
    assert!(port_open(port));

    // A regular notebook cell on the Deno kernel reaches the server while it runs.
    let kernel = Session::start(deno::KERNEL, deno::kernelspec().unwrap(), &[])
        .await
        .unwrap();
    let reply = deno_fetch(&kernel, port).await;
    assert!(reply.contains("hello from deno"), "reply: {reply}");
    assert!(http_get(port).contains("hello from deno"));
    assert_eq!(running_pid(&actor, &key), Some(first_pid));
    wait_log(&events, &format!("secret_len={}", SECRET.len())).await;
    assert_secret_only_in_environment(ws.path());
    kernel.stop().await;

    // Restart on a fixed port: the old group is gone before the new one binds.
    actor.stop(&key).await;
    assert!(
        survivors(&[first_pid], Duration::from_secs(5))
            .await
            .is_empty()
    );
    let fixed = free_port();
    let (sink, first_run) = collecting_sink();
    actor
        .start(
            key.clone(),
            spec(Language::TypeScript, &server(fixed), ws.path(), false),
            sink,
        )
        .unwrap();
    wait_event(&first_run, Duration::from_secs(60), detected_port)
        .await
        .expect("no PortDetected on the fixed port");
    let old = running_pid(&actor, &key).unwrap();
    let (sink, second_run) = collecting_sink();
    let restarted = Instant::now();
    actor
        .restart(
            key.clone(),
            spec(Language::TypeScript, &server(fixed), ws.path(), false),
            sink,
        )
        .await
        .unwrap();
    assert!(survivors(&[old], Duration::from_secs(5)).await.is_empty());
    let (at, again) = wait_event(&second_run, Duration::from_secs(60), detected_port)
        .await
        .expect("no PortDetected after the restart");
    println!("deno_restart_to_port_ms={}", (at - restarted).as_millis());
    assert_eq!(again, fixed);
    let logs = format!("{}\n{}", log_text(&first_run), log_text(&second_run)).to_lowercase();
    assert!(
        !logs.contains("addrinuse") && !logs.contains("address already in use"),
        "bind error after the restart: {logs}"
    );
    assert!(http_get(fixed).contains("hello from deno"));

    let last = running_pid(&actor, &key).unwrap();
    let stopped = Instant::now();
    actor.stop(&key).await;
    println!("deno_task_stop_ms={}", stopped.elapsed().as_millis());
    assert!(survivors(&[last], Duration::from_secs(5)).await.is_empty());
    assert!(!port_open(fixed), "the port is still bound after the stop");
    assert!(actor.list().is_empty());
    let orphans: Vec<u32> = pids_matching(&["kernbook-bg-"])
        .difference(&before)
        .copied()
        .collect();
    assert!(orphans.is_empty(), "deno processes left: {orphans:?}");
}

#[tokio::test]
#[ignore = "needs go"]
async fn go_background_server_builds_is_reachable_restarts_cleanly_and_leaves_nothing() {
    let _serial = SERIAL.lock().await;
    let before = pids_matching(&["kernbook-bg-"]);
    let folders_before = scratch_folders();
    let ws = tempfile::tempdir().unwrap();
    let actor = BackgroundTaskActor::system(Arc::new(SystemClock), true);
    let key = task_key(ws.path(), "go-server");

    let server = |addr: &str| {
        format!(
            "import (\n\t\"fmt\"\n\t\"net\"\n\t\"net/http\"\n\t\"os\"\n)\n\
             l, err := net.Listen(\"tcp\", \"{addr}\")\n\
             if err != nil {{\n\tfmt.Println(\"listen failed:\", err)\n\tos.Exit(1)\n}}\n\
             fmt.Println(\"secret_len=\", len(os.Getenv(\"KB_SECRET\")))\n\
             fmt.Println(\"listening on\", l.Addr())\n\
             http.Serve(l, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {{ fmt.Fprint(w, \"hello from go\") }}))"
        )
    };

    let (sink, events) = collecting_sink();
    let started = Instant::now();
    actor
        .start(
            key.clone(),
            spec(Language::Go, &server("127.0.0.1:0"), ws.path(), true),
            sink,
        )
        .unwrap();
    // The task is listed as Building the moment it starts.
    assert!(
        matches!(
            actor.list().first().map(|t| &t.state),
            Some(BackgroundTaskState::Building)
        ),
        "{:?}",
        actor.list()
    );
    let (detected_at, port) = wait_event(&events, Duration::from_secs(180), detected_port)
        .await
        .expect("no PortDetected from the Go server");
    let running_at = state_reached(&events, |s| {
        matches!(s, BackgroundTaskState::Running { .. })
    })
    .expect("never Running");
    let starting_at = state_reached(&events, |s| matches!(s, BackgroundTaskState::Starting))
        .expect("never Starting");
    println!("go_build_ms={}", (starting_at - started).as_millis());
    println!("go_task_running_ms={}", (running_at - started).as_millis());
    println!(
        "go_task_port_detected_ms={}",
        (detected_at - started).as_millis()
    );
    let names = state_names(&events);
    assert!(
        names.starts_with(&["Building", "Starting", "Running"]),
        "state order: {names:?}"
    );
    let first_pid = running_pid(&actor, &key).expect("the task is not Running");
    let reply = http_get(port);
    assert!(reply.contains("hello from go"), "reply: {reply}");
    wait_log(&events, &format!("secret_len= {}", SECRET.len())).await;
    assert_secret_only_in_environment(ws.path());

    // Restart on a fixed port: the old binary is gone before the new one binds.
    actor.stop(&key).await;
    assert!(
        survivors(&[first_pid], Duration::from_secs(5))
            .await
            .is_empty()
    );
    let fixed = free_port();
    let addr = format!("127.0.0.1:{fixed}");
    let (sink, first_run) = collecting_sink();
    actor
        .start(
            key.clone(),
            spec(Language::Go, &server(&addr), ws.path(), false),
            sink,
        )
        .unwrap();
    wait_event(&first_run, Duration::from_secs(180), detected_port)
        .await
        .expect("no PortDetected on the fixed port");
    let old = running_pid(&actor, &key).unwrap();
    let (sink, second_run) = collecting_sink();
    let restarted = Instant::now();
    actor
        .restart(
            key.clone(),
            spec(Language::Go, &server(&addr), ws.path(), false),
            sink,
        )
        .await
        .unwrap();
    assert!(survivors(&[old], Duration::from_secs(5)).await.is_empty());
    let (at, again) = wait_event(&second_run, Duration::from_secs(180), detected_port)
        .await
        .expect("no PortDetected after the restart");
    println!("go_restart_to_port_ms={}", (at - restarted).as_millis());
    assert_eq!(again, fixed);
    let logs = format!("{}\n{}", log_text(&first_run), log_text(&second_run)).to_lowercase();
    assert!(
        !logs.contains("address already in use") && !logs.contains("listen failed"),
        "bind error after the restart: {logs}"
    );
    assert!(http_get(fixed).contains("hello from go"));

    let last = running_pid(&actor, &key).unwrap();
    let stopped = Instant::now();
    actor.stop(&key).await;
    println!("go_task_stop_ms={}", stopped.elapsed().as_millis());
    assert!(survivors(&[last], Duration::from_secs(5)).await.is_empty());
    assert!(!port_open(fixed), "the port is still bound after the stop");
    assert!(actor.list().is_empty());
    let orphans: Vec<u32> = pids_matching(&["kernbook-bg-"])
        .difference(&before)
        .copied()
        .collect();
    assert!(orphans.is_empty(), "go processes left: {orphans:?}");
    // The build and output folders are removed with the process.
    let scratch_left: Vec<_> = scratch_folders()
        .difference(&folders_before)
        .cloned()
        .collect();
    assert!(
        scratch_left.is_empty(),
        "scratch folders left: {scratch_left:?}"
    );
}

#[tokio::test]
#[ignore = "needs deno and go"]
async fn an_untrusted_workspace_starts_no_deno_or_go_process() {
    let _serial = SERIAL.lock().await;
    let before = pids_matching(&["kernbook-bg-"]);
    let ws = tempfile::tempdir().unwrap();
    let actor = BackgroundTaskActor::system(Arc::new(SystemClock), false);
    let (sink, events) = collecting_sink();
    for (language, code) in [
        (Language::TypeScript, "console.log(1)"),
        (Language::JavaScript, "console.log(1)"),
        (Language::Go, "fmt.Println(1)"),
    ] {
        let refused = actor.start(
            task_key(ws.path(), &format!("{language:?}")),
            spec(language, code, ws.path(), true),
            sink.clone(),
        );
        assert_eq!(refused, Err(BackgroundError::Restricted), "{language:?}");
    }
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert!(actor.list().is_empty());
    assert!(events.lock().unwrap().is_empty());
    assert_eq!(pids_matching(&["kernbook-bg-"]), before);
}
