//! Long-running notebook tasks (servers, watchers, consumers) as isolated OS processes.
//!
//! The actor owns one lifecycle task per `(notebook, cell)`: it asks a [`BackgroundRunner`] to build and
//! launch the process, batches its output, detects the local ports it binds and, on stop, ends the whole
//! process group. A restart waits for the old group to be gone before the next one starts, so the port is
//! free again.

mod deno;
mod go;
mod logs;
pub mod runners;
#[cfg(test)]
mod tests;

use std::collections::{HashMap, VecDeque};
use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use kernbook_core::{CrateDependency, Dependency, StreamKind};
use serde::{Deserialize, Serialize};
use tokio::sync::{Notify, mpsc, watch};
use tokio::time::{MissedTickBehavior, interval, timeout};

use crate::clock::Clock;
pub use logs::{LogBatcher, parse_local_ports};

pub const MAX_ACTIVE_TASKS: usize = 4;
pub const LOG_RING_LINES: usize = 500;
pub const FLUSH_INTERVAL: Duration = Duration::from_millis(50);
pub const FLUSH_BYTES: usize = 64 * 1024;
/// How long a stopping group gets between SIGTERM and SIGKILL.
pub const STOP_GRACE: Duration = Duration::from_millis(1500);

#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct TaskKey {
    pub notebook_path: String,
    pub cell_id: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Language {
    Rust,
    Python,
    #[serde(rename = "ts", alias = "typescript")]
    TypeScript,
    #[serde(rename = "js", alias = "javascript")]
    JavaScript,
    #[serde(alias = "golang")]
    Go,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum BackgroundTaskState {
    Stopped,
    Building,
    Starting,
    Running {
        pid: u32,
        ports: Vec<u16>,
        started_at_ms: u64,
    },
    Stopping,
    Failed {
        message: String,
    },
}

impl BackgroundTaskState {
    /// Holds a process (or is building one) and counts against [`MAX_ACTIVE_TASKS`].
    pub fn is_active(&self) -> bool {
        !matches!(self, Self::Stopped | Self::Failed { .. })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LogLine {
    pub stream: StreamKind,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum BackgroundTaskEvent {
    StateChanged { state: BackgroundTaskState },
    LogBatch { lines: Vec<LogLine> },
    PortDetected { port: u16 },
    Exited { code: Option<i32> },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundTaskInfo {
    pub notebook_path: String,
    pub cell_id: String,
    pub language: Language,
    pub state: BackgroundTaskState,
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum BackgroundError {
    /// The workspace is not trusted; the text is what the UI matches on.
    #[error("restricted")]
    Restricted,
    #[error("at most {MAX_ACTIVE_TASKS} background tasks can run at once")]
    LimitReached,
    #[error("this task is already running; stop it first")]
    AlreadyActive,
    #[error("no runner for this language")]
    Unsupported,
}

/// What a runner needs to start one task. No `Debug`: `envs` carries secret values.
pub struct TaskSpec {
    pub language: Language,
    pub code: String,
    pub crates: Vec<CrateDependency>,
    /// The notebook's unified dependencies; Rust and Go runners read the entries of their language.
    pub dependencies: Vec<Dependency>,
    pub workspace: PathBuf,
    /// Passed with `Command::envs` only, never written to a file.
    pub envs: Vec<(String, String)>,
    /// Non-secret package environment (PYTHONPATH, DENO_CONFIG, Go caches) for the task's process.
    pub package_env: Vec<(String, String)>,
}

pub type BoxFuture<T> = Pin<Box<dyn Future<Output = T> + Send>>;
pub type Sink = Arc<dyn Fn(BackgroundTaskEvent) + Send + Sync>;
/// `None` while the process runs; then `Some(exit code)`, which is `Some(None)` after a signal.
pub type ExitWatch = watch::Receiver<Option<Option<i32>>>;

pub struct LaunchContext {
    /// Reports the `Building` / `Starting` phases.
    pub report: Arc<dyn Fn(BackgroundTaskState) + Send + Sync>,
    /// Notified when the task is stopped before it runs; a build must end its process group then.
    pub cancel: Arc<Notify>,
}

pub struct RunningProcess {
    pub pid: u32,
    pub lines: mpsc::UnboundedReceiver<LogLine>,
    pub exit: ExitWatch,
    /// SIGTERM the group, wait up to [`STOP_GRACE`], then SIGKILL it; resolves once the group is gone.
    pub terminate: Box<dyn FnOnce() -> BoxFuture<()> + Send>,
}

/// One language's way of turning code into a running process: Rust, Python, JS/TS and Go.
pub trait BackgroundRunner: Send + Sync + 'static {
    /// Whether launching starts with a build phase.
    fn builds(&self) -> bool {
        false
    }
    fn launch(
        &self,
        spec: TaskSpec,
        ctx: LaunchContext,
    ) -> BoxFuture<Result<RunningProcess, String>>;
}

/// Waits for the process to exit; a dropped sender counts as an exit without a code.
pub async fn wait_exit(exit: &mut ExitWatch) -> Option<i32> {
    match exit.wait_for(Option::is_some).await {
        Ok(v) => v.flatten(),
        Err(_) => None,
    }
}

struct Slot {
    language: Language,
    state: BackgroundTaskState,
    cancel: Arc<Notify>,
    sink: Sink,
    /// Turns true when the lifecycle task is over, or its sender is dropped.
    done: watch::Receiver<bool>,
    logs: VecDeque<LogLine>,
}

struct Inner {
    runners: HashMap<Language, Arc<dyn BackgroundRunner>>,
    clock: Arc<dyn Clock>,
    trusted: AtomicBool,
    slots: Mutex<HashMap<TaskKey, Slot>>,
}

impl Inner {
    fn slots(&self) -> MutexGuard<'_, HashMap<TaskKey, Slot>> {
        self.slots.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Stores `state` and tells the UI; `unless_stopping` keeps a late runner report from undoing a stop.
    fn set_state(&self, key: &TaskKey, state: BackgroundTaskState, unless_stopping: bool) {
        let sink = {
            let mut slots = self.slots();
            let Some(slot) = slots.get_mut(key) else {
                return;
            };
            if unless_stopping && slot.state == BackgroundTaskState::Stopping {
                return;
            }
            slot.state = state.clone();
            slot.sink.clone()
        };
        sink(BackgroundTaskEvent::StateChanged { state });
    }

    fn is_stopping(&self, key: &TaskKey) -> bool {
        self.slots()
            .get(key)
            .is_some_and(|s| s.state == BackgroundTaskState::Stopping)
    }

    /// Records a newly seen port; the new `Running` state when `port` was not known yet.
    fn add_port(&self, key: &TaskKey, port: u16) -> Option<(BackgroundTaskState, Sink)> {
        let mut slots = self.slots();
        let slot = slots.get_mut(key)?;
        let BackgroundTaskState::Running { ports, .. } = &mut slot.state else {
            return None;
        };
        if ports.contains(&port) {
            return None;
        }
        ports.push(port);
        Some((slot.state.clone(), slot.sink.clone()))
    }

    fn push_logs(&self, key: &TaskKey, lines: &[LogLine]) {
        let mut slots = self.slots();
        if let Some(slot) = slots.get_mut(key) {
            for line in lines {
                if slot.logs.len() == LOG_RING_LINES {
                    slot.logs.pop_front();
                }
                slot.logs.push_back(line.clone());
            }
        }
    }
}

pub struct BackgroundTaskActor {
    inner: Arc<Inner>,
}

impl BackgroundTaskActor {
    pub fn new(
        runners: Vec<(Language, Arc<dyn BackgroundRunner>)>,
        clock: Arc<dyn Clock>,
        trusted: bool,
    ) -> Self {
        Self {
            inner: Arc::new(Inner {
                runners: runners.into_iter().collect(),
                clock,
                trusted: AtomicBool::new(trusted),
                slots: Mutex::new(HashMap::new()),
            }),
        }
    }

    /// The Rust and Python runners that run real processes.
    pub fn system(clock: Arc<dyn Clock>, trusted: bool) -> Self {
        Self::new(runners::system_runners(), clock, trusted)
    }

    pub fn set_trusted(&self, trusted: bool) {
        self.inner.trusted.store(trusted, Ordering::SeqCst);
    }

    /// Starts the task; `sink` receives its state changes, logs and ports until it ends.
    pub fn start(&self, key: TaskKey, spec: TaskSpec, sink: Sink) -> Result<(), BackgroundError> {
        let runner = self
            .inner
            .runners
            .get(&spec.language)
            .cloned()
            .ok_or(BackgroundError::Unsupported)?;
        let initial = if runner.builds() {
            BackgroundTaskState::Building
        } else {
            BackgroundTaskState::Starting
        };
        let cancel = Arc::new(Notify::new());
        let (done_tx, done) = watch::channel(false);
        {
            let mut slots = self.inner.slots();
            // Checked under the lock: a revocation either sees this slot or is seen here.
            if !self.inner.trusted.load(Ordering::SeqCst) {
                return Err(BackgroundError::Restricted);
            }
            if slots.get(&key).is_some_and(|s| s.state.is_active()) {
                return Err(BackgroundError::AlreadyActive);
            }
            if slots.values().filter(|s| s.state.is_active()).count() >= MAX_ACTIVE_TASKS {
                return Err(BackgroundError::LimitReached);
            }
            slots.insert(
                key.clone(),
                Slot {
                    language: spec.language,
                    state: initial.clone(),
                    cancel: cancel.clone(),
                    sink: sink.clone(),
                    done,
                    logs: VecDeque::new(),
                },
            );
        }
        sink(BackgroundTaskEvent::StateChanged { state: initial });
        let inner = self.inner.clone();
        tokio::spawn(async move {
            lifecycle(&inner, &key, spec, runner, cancel, sink).await;
            // Receivers see the end of the task whether or not it got here normally.
            done_tx.send_replace(true);
        });
        Ok(())
    }

    /// Marks the task as stopping and returns what to wait on; `None` when nothing runs.
    fn begin_stop(&self, key: &TaskKey) -> Option<watch::Receiver<bool>> {
        let (sink, done, announce) = {
            let mut slots = self.inner.slots();
            let slot = slots.get_mut(key)?;
            if !slot.state.is_active() {
                return None;
            }
            let announce = slot.state != BackgroundTaskState::Stopping;
            slot.state = BackgroundTaskState::Stopping;
            slot.cancel.notify_one();
            (slot.sink.clone(), slot.done.clone(), announce)
        };
        if announce {
            sink(BackgroundTaskEvent::StateChanged {
                state: BackgroundTaskState::Stopping,
            });
        }
        Some(done)
    }

    async fn finish_stops(done: Vec<watch::Receiver<bool>>) {
        for mut done in done {
            // A closed channel means the lifecycle task is over as well.
            let _ = done.wait_for(|finished| *finished).await;
        }
    }

    /// Resolves once the task's process group is gone.
    pub async fn stop(&self, key: &TaskKey) {
        Self::finish_stops(self.begin_stop(key).into_iter().collect()).await;
    }

    /// Stops, waits for the old group to be gone (so its port is free), then starts again.
    pub async fn restart(
        &self,
        key: TaskKey,
        spec: TaskSpec,
        sink: Sink,
    ) -> Result<(), BackgroundError> {
        self.stop(&key).await;
        self.start(key, spec, sink)
    }

    async fn stop_matching(&self, keep: impl Fn(&TaskKey) -> bool) {
        let keys: Vec<TaskKey> = self
            .inner
            .slots()
            .keys()
            .filter(|k| keep(k))
            .cloned()
            .collect();
        let done = keys.iter().filter_map(|k| self.begin_stop(k)).collect();
        Self::finish_stops(done).await;
    }

    /// Called when a notebook closes.
    pub async fn stop_notebook_tasks(&self, notebook_path: &str) {
        self.stop_matching(|k| k.notebook_path == notebook_path)
            .await;
    }

    /// The workspace stopped being trusted: nothing may keep running, and nothing new starts.
    pub async fn on_trust_revoked(&self) {
        self.set_trusted(false);
        self.stop_matching(|_| true).await;
    }

    /// Stops every task within `budget`; false when time ran out first.
    pub async fn shutdown_all(&self, budget: Duration) -> bool {
        timeout(budget, self.stop_matching(|_| true)).await.is_ok()
    }

    /// Tasks that are not stopped, in a stable order.
    pub fn list(&self) -> Vec<BackgroundTaskInfo> {
        let slots = self.inner.slots();
        let mut tasks: Vec<_> = slots
            .iter()
            .filter(|(_, s)| s.state != BackgroundTaskState::Stopped)
            .map(|(k, s)| BackgroundTaskInfo {
                notebook_path: k.notebook_path.clone(),
                cell_id: k.cell_id.clone(),
                language: s.language,
                state: s.state.clone(),
            })
            .collect();
        tasks.sort_by(|a, b| (&a.notebook_path, &a.cell_id).cmp(&(&b.notebook_path, &b.cell_id)));
        tasks
    }

    /// The last [`LOG_RING_LINES`] lines already sent to the UI.
    pub fn logs(&self, key: &TaskKey) -> Vec<LogLine> {
        self.inner
            .slots()
            .get(key)
            .map(|s| s.logs.iter().cloned().collect())
            .unwrap_or_default()
    }
}

fn flush(inner: &Inner, key: &TaskKey, sink: &Sink, batch: Vec<LogLine>) {
    inner.push_logs(key, &batch);
    sink(BackgroundTaskEvent::LogBatch { lines: batch });
}

async fn lifecycle(
    inner: &Arc<Inner>,
    key: &TaskKey,
    spec: TaskSpec,
    runner: Arc<dyn BackgroundRunner>,
    cancel: Arc<Notify>,
    sink: Sink,
) {
    let report = {
        let (inner, key) = (inner.clone(), key.clone());
        Arc::new(move |state| inner.set_state(&key, state, true))
    };
    let ctx = LaunchContext {
        report,
        cancel: cancel.clone(),
    };
    let mut process = match runner.launch(spec, ctx).await {
        Ok(process) => process,
        Err(message) => {
            let state = if inner.is_stopping(key) {
                BackgroundTaskState::Stopped
            } else {
                BackgroundTaskState::Failed { message }
            };
            inner.set_state(key, state, false);
            return;
        }
    };
    inner.set_state(
        key,
        BackgroundTaskState::Running {
            pid: process.pid,
            ports: Vec::new(),
            started_at_ms: inner.clock.now_ms(),
        },
        true,
    );

    let terminate = process.terminate;
    let mut batcher = LogBatcher::default();
    let mut tick = interval(FLUSH_INTERVAL);
    tick.set_missed_tick_behavior(MissedTickBehavior::Delay);
    let (mut lines_open, mut stop_requested) = (true, false);
    let code = loop {
        tokio::select! {
            biased;
            () = cancel.notified() => {
                stop_requested = true;
                terminate().await;
                break process.exit.borrow().flatten();
            }
            line = process.lines.recv(), if lines_open => match line {
                Some(line) => {
                    for port in parse_local_ports(&line.text) {
                        if let Some((state, sink)) = inner.add_port(key, port) {
                            sink(BackgroundTaskEvent::PortDetected { port });
                            sink(BackgroundTaskEvent::StateChanged { state });
                        }
                    }
                    if let Some(batch) = batcher.push(line) {
                        flush(inner, key, &sink, batch);
                    }
                }
                None => lines_open = false,
            },
            _ = tick.tick() => {
                if let Some(batch) = batcher.take() {
                    flush(inner, key, &sink, batch);
                }
            }
            code = wait_exit(&mut process.exit) => break code,
        }
    };
    // Whatever the process wrote last is still queued.
    while let Ok(line) = process.lines.try_recv() {
        if let Some(batch) = batcher.push(line) {
            flush(inner, key, &sink, batch);
        }
    }
    if let Some(batch) = batcher.take() {
        flush(inner, key, &sink, batch);
    }
    sink(BackgroundTaskEvent::Exited { code });
    let state = match code {
        _ if stop_requested || inner.is_stopping(key) => BackgroundTaskState::Stopped,
        Some(0) => BackgroundTaskState::Stopped,
        Some(code) => BackgroundTaskState::Failed {
            message: format!("exited with code {code}"),
        },
        None => BackgroundTaskState::Failed {
            message: "ended by a signal".into(),
        },
    };
    inner.set_state(key, state, false);
}
