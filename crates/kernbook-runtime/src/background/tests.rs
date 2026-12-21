#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::atomic::AtomicU64;
use std::time::Duration;

use super::*;

struct FakeClock(AtomicU64);

impl Clock for FakeClock {
    fn now_ms(&self) -> u64 {
        self.0.load(Ordering::Relaxed)
    }
}

struct FakeProc {
    lines: mpsc::UnboundedSender<LogLine>,
    exit: Arc<watch::Sender<Option<Option<i32>>>>,
}

/// Runs no process: the test feeds lines and the exit through `procs`.
#[derive(Clone, Default)]
struct FakeRunner {
    builds: bool,
    /// A launch waits here, as a slow build would, until released or cancelled.
    hold: Option<Arc<Notify>>,
    stop_delay: Duration,
    procs: Arc<Mutex<Vec<FakeProc>>>,
    journal: Arc<Mutex<Vec<String>>>,
}

impl BackgroundRunner for FakeRunner {
    fn builds(&self) -> bool {
        self.builds
    }

    fn launch(
        &self,
        _spec: TaskSpec,
        ctx: LaunchContext,
    ) -> BoxFuture<Result<RunningProcess, String>> {
        let me = self.clone();
        Box::pin(async move {
            if me.builds {
                (ctx.report)(BackgroundTaskState::Building);
            }
            if let Some(hold) = &me.hold {
                tokio::select! {
                    () = ctx.cancel.notified() => return Err("cancelled".into()),
                    () = hold.notified() => {}
                }
            }
            (ctx.report)(BackgroundTaskState::Starting);
            let (lines_tx, lines) = mpsc::unbounded_channel();
            let (exit_tx, exit) = watch::channel(None);
            let exit_tx = Arc::new(exit_tx);
            let pid = 100 + u32::try_from(me.procs.lock().unwrap().len()).unwrap();
            me.journal.lock().unwrap().push(format!("launch {pid}"));
            me.procs.lock().unwrap().push(FakeProc {
                lines: lines_tx,
                exit: exit_tx.clone(),
            });
            let (delay, journal) = (me.stop_delay, me.journal.clone());
            Ok(RunningProcess {
                pid,
                lines,
                exit,
                terminate: Box::new(move || {
                    Box::pin(async move {
                        tokio::time::sleep(delay).await;
                        journal.lock().unwrap().push(format!("gone {pid}"));
                        exit_tx.send_replace(Some(None));
                    })
                }),
            })
        })
    }
}

type Events = Arc<Mutex<Vec<BackgroundTaskEvent>>>;

fn collector() -> (Sink, Events) {
    let events: Events = Arc::default();
    let store = events.clone();
    (Arc::new(move |e| store.lock().unwrap().push(e)), events)
}

fn actor(runner: &FakeRunner, trusted: bool) -> (BackgroundTaskActor, Arc<FakeClock>) {
    let clock = Arc::new(FakeClock(AtomicU64::new(42)));
    let runner: Arc<dyn BackgroundRunner> = Arc::new(runner.clone());
    let actor = BackgroundTaskActor::new(
        vec![(Language::Python, runner.clone()), (Language::Rust, runner)],
        clock.clone(),
        trusted,
    );
    (actor, clock)
}

fn key(cell: &str) -> TaskKey {
    TaskKey {
        notebook_path: "/w/a.md".into(),
        cell_id: cell.into(),
    }
}

fn spec() -> TaskSpec {
    TaskSpec {
        language: Language::Python,
        code: String::new(),
        crates: Vec::new(),
        dependencies: Vec::new(),
        workspace: PathBuf::new(),
        envs: Vec::new(),
        package_env: Vec::new(),
    }
}

async fn settle() {
    for _ in 0..50 {
        tokio::task::yield_now().await;
    }
}

fn states(events: &Events) -> Vec<BackgroundTaskState> {
    events
        .lock()
        .unwrap()
        .iter()
        .filter_map(|e| match e {
            BackgroundTaskEvent::StateChanged { state } => Some(state.clone()),
            _ => None,
        })
        .collect()
}

fn state_of(actor: &BackgroundTaskActor, key: &TaskKey) -> Option<BackgroundTaskState> {
    actor.inner.slots().get(key).map(|s| s.state.clone())
}

#[tokio::test(start_paused = true)]
async fn start_builds_runs_and_exits_cleanly() {
    let runner = FakeRunner {
        builds: true,
        ..FakeRunner::default()
    };
    let (actor, _) = actor(&runner, true);
    let (sink, events) = collector();
    actor.start(key("c"), spec(), sink).unwrap();
    settle().await;
    assert_eq!(
        states(&events),
        [
            BackgroundTaskState::Building,
            BackgroundTaskState::Building,
            BackgroundTaskState::Starting,
            BackgroundTaskState::Running {
                pid: 100,
                ports: vec![],
                started_at_ms: 42
            },
        ]
    );
    runner.procs.lock().unwrap()[0]
        .exit
        .send_replace(Some(Some(0)));
    settle().await;
    assert_eq!(
        state_of(&actor, &key("c")),
        Some(BackgroundTaskState::Stopped)
    );
    assert!(
        events
            .lock()
            .unwrap()
            .contains(&BackgroundTaskEvent::Exited { code: Some(0) })
    );
}

#[tokio::test(start_paused = true)]
async fn crash_and_launch_failure_end_as_failed() {
    let runner = FakeRunner::default();
    let (actor, _) = actor(&runner, true);
    let (sink, _) = collector();
    actor.start(key("c"), spec(), sink).unwrap();
    settle().await;
    runner.procs.lock().unwrap()[0]
        .exit
        .send_replace(Some(Some(3)));
    settle().await;
    assert_eq!(
        state_of(&actor, &key("c")),
        Some(BackgroundTaskState::Failed {
            message: "exited with code 3".into()
        })
    );
    // A failed task can be started again, and does not hold a slot.
    let (sink, _) = collector();
    assert!(actor.start(key("c"), spec(), sink).is_ok());
}

#[tokio::test(start_paused = true)]
async fn restart_waits_for_the_old_process_to_be_gone() {
    let runner = FakeRunner {
        stop_delay: Duration::from_secs(1),
        ..FakeRunner::default()
    };
    let (actor, _) = actor(&runner, true);
    let (sink, events) = collector();
    actor.start(key("c"), spec(), sink.clone()).unwrap();
    settle().await;
    actor.restart(key("c"), spec(), sink).await.unwrap();
    settle().await;
    assert_eq!(
        *runner.journal.lock().unwrap(),
        ["launch 100", "gone 100", "launch 101"]
    );
    let seen = states(&events);
    assert!(seen.contains(&BackgroundTaskState::Stopping));
    assert!(matches!(
        seen.last(),
        Some(BackgroundTaskState::Running { pid: 101, .. })
    ));
}

#[tokio::test(start_paused = true)]
async fn at_most_four_tasks_are_active() {
    let runner = FakeRunner::default();
    let (actor, _) = actor(&runner, true);
    for cell in ["1", "2", "3", "4"] {
        actor.start(key(cell), spec(), collector().0).unwrap();
    }
    assert_eq!(
        actor.start(key("5"), spec(), collector().0),
        Err(BackgroundError::LimitReached)
    );
    assert_eq!(
        actor.start(key("1"), spec(), collector().0),
        Err(BackgroundError::AlreadyActive)
    );
    settle().await;
    actor.stop(&key("2")).await;
    assert!(actor.start(key("5"), spec(), collector().0).is_ok());
}

#[tokio::test(start_paused = true)]
async fn logs_are_batched_and_ringed() {
    let runner = FakeRunner::default();
    let (actor, _) = actor(&runner, true);
    let (sink, events) = collector();
    actor.start(key("c"), spec(), sink).unwrap();
    settle().await;
    let tx = runner.procs.lock().unwrap()[0].lines.clone();
    let line = |text: String| LogLine {
        stream: StreamKind::Stdout,
        text,
    };
    for i in 0..600 {
        tx.send(line(format!("line {i}"))).unwrap();
    }
    settle().await;
    let batches = |events: &Events| {
        events
            .lock()
            .unwrap()
            .iter()
            .filter(|e| matches!(e, BackgroundTaskEvent::LogBatch { .. }))
            .count()
    };
    assert_eq!(batches(&events), 0, "nothing is sent before the tick");
    tokio::time::sleep(FLUSH_INTERVAL).await;
    settle().await;
    assert_eq!(batches(&events), 1);
    let kept = actor.logs(&key("c"));
    assert_eq!((kept.len(), kept[0].text.as_str()), (500, "line 100"));

    // A batch of 64 KB goes out without waiting for the tick.
    tx.send(line("x".repeat(FLUSH_BYTES))).unwrap();
    settle().await;
    assert_eq!(batches(&events), 2);
}

#[test]
fn batcher_flushes_at_64_kb() {
    let mut batcher = LogBatcher::default();
    let line = |n: usize| LogLine {
        stream: StreamKind::Stderr,
        text: "a".repeat(n),
    };
    assert!(batcher.push(line(FLUSH_BYTES - 1)).is_none());
    assert_eq!(batcher.push(line(1)).map(|b| b.len()), Some(2));
    assert!(batcher.take().is_none());
}

#[test]
fn only_local_bind_addresses_are_ports() {
    let ports = |s: &str| parse_local_ports(s);
    assert_eq!(ports("Listening on http://127.0.0.1:8080"), [8080]);
    assert_eq!(
        ports("serving localhost:3000, [::1]:5173 and 0.0.0.0:9000"),
        [3000, 9000, 5173]
    );
    assert_eq!(ports("bound 127.0.0.1:8080 127.0.0.1:8080"), [8080]);
    for rejected in [
        "listening on 192.168.1.5:8080",
        "connect example.com:443",
        "a.localhost:80",
        "mylocalhost:80",
        "10.127.0.0.1:80",
        "127.0.0.1:0",
        "127.0.0.1:70000",
        "127.0.0.1:",
    ] {
        assert!(ports(rejected).is_empty(), "{rejected}");
    }
}

#[tokio::test(start_paused = true)]
async fn detected_ports_reach_the_events_and_the_state() {
    let runner = FakeRunner::default();
    let (actor, _) = actor(&runner, true);
    let (sink, events) = collector();
    actor.start(key("c"), spec(), sink).unwrap();
    settle().await;
    let tx = runner.procs.lock().unwrap()[0].lines.clone();
    tx.send(LogLine {
        stream: StreamKind::Stderr,
        text: "on 127.0.0.1:8080 and 10.0.0.5:9000".into(),
    })
    .unwrap();
    settle().await;
    assert!(
        events
            .lock()
            .unwrap()
            .contains(&BackgroundTaskEvent::PortDetected { port: 8080 })
    );
    assert_eq!(
        state_of(&actor, &key("c")),
        Some(BackgroundTaskState::Running {
            pid: 100,
            ports: vec![8080],
            started_at_ms: 42
        })
    );
    assert_eq!(actor.list()[0].state, state_of(&actor, &key("c")).unwrap());
}

#[tokio::test(start_paused = true)]
async fn untrusted_workspace_cannot_start_and_revocation_stops_everything() {
    let runner = FakeRunner::default();
    let (actor, _) = actor(&runner, false);
    assert_eq!(
        actor.start(key("c"), spec(), collector().0),
        Err(BackgroundError::Restricted)
    );
    assert_eq!(BackgroundError::Restricted.to_string(), "restricted");
    actor.set_trusted(true);
    actor.start(key("c"), spec(), collector().0).unwrap();
    settle().await;
    actor.on_trust_revoked().await;
    assert_eq!(
        state_of(&actor, &key("c")),
        Some(BackgroundTaskState::Stopped)
    );
    assert_eq!(
        actor.start(key("c"), spec(), collector().0),
        Err(BackgroundError::Restricted)
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_start_racing_a_revocation_never_outlives_it() {
    for _ in 0..200 {
        let runner = FakeRunner::default();
        let actor = Arc::new(actor(&runner, true).0);
        let starter = {
            let actor = actor.clone();
            tokio::task::spawn_blocking(move || {
                // Keeps starting until the revocation is seen.
                for i in 0.. {
                    let key = key(&format!("c{}", i % MAX_ACTIVE_TASKS));
                    if actor.start(key.clone(), spec(), collector().0)
                        == Err(BackgroundError::Restricted)
                    {
                        break;
                    }
                }
            })
        };
        tokio::task::yield_now().await;
        actor.on_trust_revoked().await;
        starter.await.unwrap();
        settle().await;
        let active: Vec<_> = actor
            .list()
            .into_iter()
            .filter(|t| t.state.is_active())
            .collect();
        assert!(
            active.is_empty(),
            "still active after revocation: {active:?}"
        );
    }
}

#[tokio::test(start_paused = true)]
async fn closing_a_notebook_stops_only_its_tasks() {
    let runner = FakeRunner::default();
    let (actor, _) = actor(&runner, true);
    let other = TaskKey {
        notebook_path: "/w/b.md".into(),
        cell_id: "c".into(),
    };
    actor.start(key("c"), spec(), collector().0).unwrap();
    actor.start(other.clone(), spec(), collector().0).unwrap();
    settle().await;
    actor.stop_notebook_tasks("/w/a.md").await;
    assert_eq!(
        state_of(&actor, &key("c")),
        Some(BackgroundTaskState::Stopped)
    );
    assert!(matches!(
        state_of(&actor, &other),
        Some(BackgroundTaskState::Running { .. })
    ));
    assert_eq!(actor.list().len(), 1);
}

#[tokio::test(start_paused = true)]
async fn shutdown_all_stops_every_task_within_the_budget() {
    let runner = FakeRunner {
        stop_delay: Duration::from_millis(300),
        ..FakeRunner::default()
    };
    let (actor, _) = actor(&runner, true);
    for cell in ["1", "2", "3"] {
        actor.start(key(cell), spec(), collector().0).unwrap();
    }
    settle().await;
    assert!(actor.shutdown_all(Duration::from_secs(2)).await);
    assert!(actor.list().is_empty());
    // Past the budget the caller is told, and the stop carries on.
    let slow = FakeRunner {
        stop_delay: Duration::from_secs(10),
        ..FakeRunner::default()
    };
    let (actor, _) = self::actor(&slow, true);
    actor.start(key("1"), spec(), collector().0).unwrap();
    settle().await;
    assert!(!actor.shutdown_all(Duration::from_secs(1)).await);
}

#[tokio::test(start_paused = true)]
async fn stopping_during_the_build_ends_as_stopped() {
    let runner = FakeRunner {
        builds: true,
        hold: Some(Arc::default()),
        ..FakeRunner::default()
    };
    let (actor, _) = actor(&runner, true);
    let (sink, events) = collector();
    actor.start(key("c"), spec(), sink).unwrap();
    settle().await;
    actor.stop(&key("c")).await;
    assert_eq!(
        state_of(&actor, &key("c")),
        Some(BackgroundTaskState::Stopped)
    );
    assert!(runner.procs.lock().unwrap().is_empty());
    assert!(
        !states(&events)
            .iter()
            .any(|s| matches!(s, BackgroundTaskState::Failed { .. }))
    );
}

#[tokio::test(start_paused = true)]
async fn events_serialize_to_the_shapes_of_the_ui() {
    let running = BackgroundTaskState::Running {
        pid: 7,
        ports: vec![80],
        started_at_ms: 9,
    };
    assert_eq!(
        serde_json::to_value(BackgroundTaskEvent::StateChanged { state: running }).unwrap(),
        serde_json::json!({"type":"state_changed","state":{"state":"running","pid":7,"ports":[80],"started_at_ms":9}})
    );
    assert_eq!(
        serde_json::to_value(BackgroundTaskEvent::LogBatch {
            lines: vec![LogLine {
                stream: StreamKind::Stderr,
                text: "x".into()
            }]
        })
        .unwrap(),
        serde_json::json!({"type":"log_batch","lines":[{"stream":"stderr","text":"x"}]})
    );
    assert_eq!(
        serde_json::to_value(BackgroundTaskEvent::Exited { code: None }).unwrap(),
        serde_json::json!({"type":"exited","code":null})
    );
    assert_eq!(
        serde_json::to_value(BackgroundTaskState::Failed {
            message: "m".into()
        })
        .unwrap(),
        serde_json::json!({"state":"failed","message":"m"})
    );
}
