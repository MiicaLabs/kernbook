//! The warm-kernel pool. One actor owns the Rust warm slot and the list of kernels handed out; callers talk to
//! it through [`KernelPool`]. The actor never waits on a kernel: anything that must be stopped is returned to
//! the caller, which stops it.

use std::collections::VecDeque;
use std::sync::Arc;
use std::time::Duration;

use serde::Serialize;
use tokio::sync::{mpsc, oneshot, watch};
use tokio::task::{JoinHandle, JoinSet};
use zeroize::Zeroizing;

use crate::clock::Clock;
use crate::evcxr_config::WARMUP_CELLS;
use crate::metrics::KernelTimingReport;
use crate::spawner::{KernelSpawner, PooledKernel, SpawnRequest};
use crate::{Error, Result};

/// A warm slot nobody took within this long is stopped.
pub const WARM_TTL_MS: u64 = 5 * 60 * 1000;
pub const GC_INTERVAL: Duration = Duration::from_secs(30);
/// How long kernels get to exit on their own at shutdown before their process groups are killed.
pub const SHUTDOWN_GRACE: Duration = Duration::from_secs(2);
const RUST: &str = "rust";

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DisabledReason {
    Preference,
    Untrusted,
    RustMissing,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum WarmSlotState {
    Cold,
    Warming,
    Warm { warmed_at_ms: u64 },
    Disabled { reason: DisabledReason },
}

/// A kernel handed out to a notebook.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AttachedSlot {
    pub language: String,
    pub notebook_id: String,
}

/// What the UI sees of the pool; pushed on every change.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PoolStateDto {
    pub rust: WarmSlotState,
    pub attached: Vec<AttachedSlot>,
    pub prewarm_enabled: bool,
    pub timing: Option<KernelTimingReport>,
}

/// What the app knows when the first frame is painted.
#[derive(Debug, Clone, Default)]
pub struct PrewarmRequest {
    /// Languages of the open notebook's cells; empty when none is open.
    pub notebook_languages: Vec<String>,
    pub trusted: bool,
    /// `rustc` and the Rust kernelspec are both installed.
    pub rust_available: bool,
    /// Rust ran in the last 7 days.
    pub rust_recently_used: bool,
}

pub struct AcquireRequest {
    /// Kernelspec name, e.g. `rust` or `python3`.
    pub language: String,
    pub notebook_id: String,
    /// The notebook's secrets as environment variables. A kernel that gets any is never shared.
    pub env: Vec<(String, Zeroizing<String>)>,
    /// Non-secret package environment (PYTHONPATH, DENO_CONFIG, Go caches); it does not block the warm slot.
    pub extra_env: Vec<(String, String)>,
}

struct ClaimInfo {
    language: String,
    notebook_id: String,
    has_secrets: bool,
}

enum Claim<K> {
    /// The warm kernel, already attached to the notebook.
    Slot(Arc<K>),
    /// Start a kernel for this notebook.
    Spawn,
    Closed,
}

struct Warmed<K> {
    kernel: Arc<K>,
    spawn_to_ready_ms: u64,
    warmup_cell_ms: u64,
}

/// Empties the compile cache and returns the bytes freed; runs on a blocking thread.
type PurgeJob = Box<dyn FnOnce() -> std::result::Result<u64, String> + Send>;

enum Msg<K> {
    Prewarm {
        req: PrewarmRequest,
        reply: oneshot::Sender<Vec<Arc<K>>>,
    },
    SetEnabled {
        enabled: bool,
        reply: oneshot::Sender<Vec<Arc<K>>>,
    },
    Warmed {
        epoch: u64,
        outcome: Result<Warmed<K>>,
    },
    Claim {
        info: ClaimInfo,
        reply: oneshot::Sender<Claim<K>>,
    },
    Attach {
        notebook_id: String,
        language: String,
        kernel: Arc<K>,
        reply: oneshot::Sender<bool>,
    },
    Detach {
        kernel: Arc<K>,
        reply: oneshot::Sender<()>,
    },
    NoteCell {
        kernel: Arc<K>,
        ms: u64,
        reply: oneshot::Sender<()>,
    },
    SetTrusted {
        trusted: bool,
        reply: oneshot::Sender<Vec<Arc<K>>>,
    },
    Gc {
        reply: oneshot::Sender<Vec<Arc<K>>>,
    },
    Purge {
        job: PurgeJob,
        reply: oneshot::Sender<std::result::Result<u64, String>>,
    },
    Shutdown {
        reply: oneshot::Sender<Vec<Arc<K>>>,
    },
}

enum Slot<K> {
    Cold,
    Warming { epoch: u64, task: JoinHandle<()> },
    Warm { kernel: Arc<K>, at_ms: u64 },
    Disabled(DisabledReason),
}

struct Attached<K> {
    notebook_id: String,
    language: String,
    kernel: Arc<K>,
    /// No cell has run on it yet, so the next one is the "first user cell".
    first_cell_pending: bool,
    from_warm: bool,
}

struct Actor<S: KernelSpawner> {
    spawner: Arc<S>,
    clock: Arc<dyn Clock>,
    me: mpsc::WeakSender<Msg<S::Kernel>>,
    state: watch::Sender<PoolStateDto>,
    enabled: bool,
    slot: Slot<S::Kernel>,
    epoch: u64,
    /// The last prewarm request, replayed when the preference is switched back on.
    last: Option<PrewarmRequest>,
    attached: Vec<Attached<S::Kernel>>,
    timing: Option<KernelTimingReport>,
    /// Acquisitions waiting for the Rust slot that is warming.
    waiters: VecDeque<(ClaimInfo, oneshot::Sender<Claim<S::Kernel>>)>,
    closed: bool,
}

impl<S: KernelSpawner> Actor<S> {
    async fn run(mut self, mut rx: mpsc::Receiver<Msg<S::Kernel>>) {
        while let Some(msg) = rx.recv().await {
            self.handle(msg).await;
        }
        // Every handle is gone: nothing can stop these kernels later.
        let leftovers = self.take_everything().await;
        for kernel in leftovers {
            kernel.kill();
        }
    }

    /// Publishes the new state, then answers: a caller that has its answer sees the state it caused.
    fn done<T>(&self, reply: oneshot::Sender<T>, value: T) {
        self.publish();
        let _ = reply.send(value);
    }

    fn publish(&self) {
        let next = PoolStateDto {
            rust: match &self.slot {
                Slot::Cold => WarmSlotState::Cold,
                Slot::Warming { .. } => WarmSlotState::Warming,
                Slot::Warm { at_ms, .. } => WarmSlotState::Warm {
                    warmed_at_ms: *at_ms,
                },
                Slot::Disabled(reason) => WarmSlotState::Disabled { reason: *reason },
            },
            attached: self
                .attached
                .iter()
                .map(|a| AttachedSlot {
                    language: a.language.clone(),
                    notebook_id: a.notebook_id.clone(),
                })
                .collect(),
            prewarm_enabled: self.enabled,
            timing: self.timing.clone(),
        };
        self.state.send_if_modified(|current| {
            let changed = *current != next;
            if changed {
                *current = next;
            }
            changed
        });
    }

    async fn handle(&mut self, msg: Msg<S::Kernel>) {
        match msg {
            Msg::Prewarm { req, reply } => {
                let evicted = if self.closed {
                    Vec::new()
                } else {
                    self.last = Some(req.clone());
                    self.evaluate(req).await
                };
                self.done(reply, evicted);
            }
            Msg::SetEnabled { enabled, reply } => {
                let mut evicted = Vec::new();
                self.enabled = enabled;
                if !enabled {
                    evicted.extend(
                        self.clear_slot(Slot::Disabled(DisabledReason::Preference))
                            .await,
                    );
                } else if matches!(self.slot, Slot::Disabled(DisabledReason::Preference)) {
                    self.slot = Slot::Cold;
                    if let (Some(last), false) = (self.last.clone(), self.closed) {
                        evicted = self.evaluate(last).await;
                    }
                }
                self.done(reply, evicted);
            }
            Msg::Warmed { epoch, outcome } => {
                self.warmed(epoch, outcome).await;
                self.publish();
            }
            Msg::Claim { info, reply } => self.claim(info, reply).await,
            Msg::Attach {
                notebook_id,
                language,
                kernel,
                reply,
            } => {
                let open = !self.closed;
                if open {
                    self.attach(notebook_id, language, kernel, false);
                }
                self.done(reply, open);
            }
            Msg::Detach { kernel, reply } => {
                self.attached.retain(|a| !Arc::ptr_eq(&a.kernel, &kernel));
                self.done(reply, ());
            }
            Msg::NoteCell { kernel, ms, reply } => {
                if let Some(a) = self.attached.iter_mut().find(|a| {
                    Arc::ptr_eq(&a.kernel, &kernel) && a.language == RUST && a.first_cell_pending
                }) {
                    a.first_cell_pending = false;
                    let timing = self.timing.get_or_insert_with(Default::default);
                    timing.first_user_cell_ms = Some(ms);
                    timing.first_user_from_warm_slot = Some(a.from_warm);
                    tracing::info!(first_user_cell_ms = ms, from_warm_slot = a.from_warm);
                }
                self.done(reply, ());
            }
            Msg::SetTrusted { trusted, reply } => {
                let evicted = match self.last.as_mut() {
                    Some(last) if !self.closed => {
                        last.trusted = trusted;
                        let last = last.clone();
                        self.evaluate(last).await
                    }
                    _ => Vec::new(),
                };
                self.done(reply, evicted);
            }
            Msg::Gc { reply } => {
                let now = self.clock.now_ms();
                let expired = matches!(
                    self.slot,
                    Slot::Warm { at_ms, .. } if now.saturating_sub(at_ms) >= WARM_TTL_MS
                );
                let evicted = if expired {
                    self.clear_slot(Slot::Cold).await.into_iter().collect()
                } else {
                    Vec::new()
                };
                self.done(reply, evicted);
            }
            Msg::Purge { job, reply } => {
                let answer = self.purge(job).await;
                self.done(reply, answer);
            }
            Msg::Shutdown { reply } => {
                self.closed = true;
                for (_, waiter) in self.waiters.drain(..) {
                    let _ = waiter.send(Claim::Closed);
                }
                let everything = self.take_everything().await;
                self.done(reply, everything);
            }
        }
    }

    /// Replaces the slot with `next`. Returns the kernel a warm slot held. A warm-up in flight is cancelled, and
    /// waited for: dropping it kills the process group of the kernel it was starting. Whoever waited for it is
    /// told to start its own kernel.
    async fn clear_slot(&mut self, next: Slot<S::Kernel>) -> Option<Arc<S::Kernel>> {
        match std::mem::replace(&mut self.slot, next) {
            Slot::Warm { kernel, .. } => Some(kernel),
            Slot::Warming { task, .. } => {
                task.abort();
                let _ = task.await;
                for (_, waiter) in self.waiters.drain(..) {
                    let _ = waiter.send(Claim::Spawn);
                }
                None
            }
            Slot::Cold | Slot::Disabled(_) => None,
        }
    }

    async fn take_everything(&mut self) -> Vec<Arc<S::Kernel>> {
        let mut kernels: Vec<_> = self.clear_slot(Slot::Cold).await.into_iter().collect();
        kernels.extend(self.attached.drain(..).map(|a| a.kernel));
        kernels
    }

    /// Applies the prewarm rules to the slot; returns the warm kernel they make obsolete.
    async fn evaluate(&mut self, req: PrewarmRequest) -> Vec<Arc<S::Kernel>> {
        let disabled = if !self.enabled {
            Some(DisabledReason::Preference)
        } else if !req.trusted {
            Some(DisabledReason::Untrusted)
        } else if !req.rust_available {
            Some(DisabledReason::RustMissing)
        } else {
            None
        };
        if let Some(reason) = disabled {
            return self
                .clear_slot(Slot::Disabled(reason))
                .await
                .into_iter()
                .collect();
        }
        if matches!(self.slot, Slot::Disabled(_)) {
            self.slot = Slot::Cold;
        }
        // A notebook decides for itself; with none open, one standby slot if Rust is in regular use.
        let wanted = if req.notebook_languages.is_empty() {
            req.rust_recently_used
        } else {
            req.notebook_languages
                .iter()
                .any(|l| l.eq_ignore_ascii_case(RUST))
        };
        if wanted && matches!(self.slot, Slot::Cold) {
            self.start_warming();
        }
        Vec::new()
    }

    /// Spawns a Rust kernel with no secrets and warms it, off the actor; the result comes back as `Warmed`.
    fn start_warming(&mut self) {
        let Some(tx) = self.me.upgrade() else { return };
        self.epoch += 1;
        let epoch = self.epoch;
        let (spawner, clock) = (self.spawner.clone(), self.clock.clone());
        let task = tokio::spawn(async move {
            let started = clock.now_ms();
            let outcome = async {
                let kernel = Arc::new(
                    spawner
                        .spawn(SpawnRequest {
                            language: RUST.into(),
                            env: Vec::new(),
                            extra_env: Vec::new(),
                        })
                        .await?,
                );
                let ready = clock.now_ms();
                for cell in WARMUP_CELLS {
                    if let Err(e) = kernel.run_silent(cell).await {
                        kernel.stop().await;
                        return Err(e);
                    }
                }
                Ok(Warmed {
                    kernel,
                    spawn_to_ready_ms: ready.saturating_sub(started),
                    warmup_cell_ms: clock.now_ms().saturating_sub(ready),
                })
            }
            .await;
            let _ = tx.send(Msg::Warmed { epoch, outcome }).await;
        });
        self.slot = Slot::Warming { epoch, task };
    }

    async fn warmed(&mut self, epoch: u64, outcome: Result<Warmed<S::Kernel>>) {
        let current = matches!(self.slot, Slot::Warming { epoch: e, .. } if e == epoch);
        match outcome {
            // The slot was disabled or the pool closed meanwhile: an idle neutral kernel nobody needs.
            Ok(warmed) if !current => {
                warmed.kernel.kill();
                return;
            }
            Err(_) if !current => return,
            Err(e) => {
                tracing::warn!("could not warm a Rust kernel: {e}");
                self.slot = Slot::Cold;
            }
            Ok(warmed) => {
                tracing::info!(
                    spawn_to_ready_ms = warmed.spawn_to_ready_ms,
                    warmup_cell_ms = warmed.warmup_cell_ms,
                    "rust kernel warm"
                );
                let timing = self.timing.get_or_insert_with(Default::default);
                timing.spawn_to_ready_ms = Some(warmed.spawn_to_ready_ms);
                timing.warmup_cell_ms = Some(warmed.warmup_cell_ms);
                self.slot = Slot::Warm {
                    kernel: warmed.kernel,
                    at_ms: self.clock.now_ms(),
                };
            }
        }
        // The first waiter takes the slot; the others, and all of them after a failure, start their own.
        for (info, reply) in std::mem::take(&mut self.waiters) {
            self.claim(info, reply).await;
        }
    }

    async fn claim(&mut self, info: ClaimInfo, reply: oneshot::Sender<Claim<S::Kernel>>) {
        if reply.is_closed() {
            return;
        }
        if self.closed {
            let _ = reply.send(Claim::Closed);
            return;
        }
        // A kernel started with secrets must not come from, or go back to, the shared slot.
        if info.language == RUST && !info.has_secrets {
            if matches!(self.slot, Slot::Warming { .. }) {
                self.waiters.push_back((info, reply));
                return;
            }
            let warm = match &self.slot {
                Slot::Warm { kernel, .. } => Some(kernel.clone()),
                _ => None,
            };
            if let Some(kernel) = warm {
                if kernel.is_alive().await {
                    self.slot = Slot::Cold;
                    self.attach(info.notebook_id, info.language, kernel.clone(), true);
                    self.done(reply, Claim::Slot(kernel));
                    return;
                }
                self.slot = Slot::Cold;
            }
        }
        self.done(reply, Claim::Spawn);
    }

    fn attach(
        &mut self,
        notebook_id: String,
        language: String,
        kernel: Arc<S::Kernel>,
        from_warm: bool,
    ) {
        self.attached.push(Attached {
            notebook_id,
            language,
            kernel,
            first_cell_pending: true,
            from_warm,
        });
    }

    /// Runs `job` (the purge of the compile cache) with the Rust kernels out of its way, as one step of the
    /// actor: no kernel is handed out meanwhile, and every Rust kernel of a notebook is paused, so no cell
    /// can start. Refused while a Rust cell is running or the slot is warming. An idle warm slot is stopped
    /// first, so nothing keeps references to the purged entries. A kernel of a notebook, idle, is left
    /// running: stopping it would lose the user's variables.
    async fn purge(&mut self, job: PurgeJob) -> std::result::Result<u64, String> {
        if matches!(self.slot, Slot::Warming { .. }) {
            return Err("the Rust kernel is warming up: try again in a moment".into());
        }
        let mut paused = Vec::new();
        for attached in self.attached.iter().filter(|a| a.language == RUST) {
            let Some(pause) = attached.kernel.try_pause() else {
                return Err("a Rust cell is running: wait for it to finish or interrupt it".into());
            };
            paused.push(pause);
        }
        if let Some(warm) = self.clear_slot(Slot::Cold).await {
            warm.stop().await;
        }
        let freed = tokio::task::spawn_blocking(job)
            .await
            .map_err(|e| e.to_string())?;
        drop(paused);
        freed
    }
}

struct Inner<S: KernelSpawner> {
    tx: mpsc::Sender<Msg<S::Kernel>>,
    state: watch::Receiver<PoolStateDto>,
    spawner: Arc<S>,
}

/// Handle to the pool actor; clones share it.
pub struct KernelPool<S: KernelSpawner> {
    inner: Arc<Inner<S>>,
}

impl<S: KernelSpawner> Clone for KernelPool<S> {
    fn clone(&self) -> Self {
        Self {
            inner: self.inner.clone(),
        }
    }
}

fn stopped() -> Error {
    Error::Kernel("the kernel pool is shut down".into())
}

/// Stops each kernel, one after the other.
async fn stop_all<K: PooledKernel>(kernels: Vec<Arc<K>>) {
    for kernel in kernels {
        kernel.stop().await;
    }
}

impl<S: KernelSpawner> KernelPool<S> {
    /// Starts the actor and its 30 s garbage-collection tick on the current Tokio runtime.
    pub fn new(spawner: S, clock: Arc<dyn Clock>, prewarm_enabled: bool) -> Self {
        let (tx, rx) = mpsc::channel(32);
        let initial = PoolStateDto {
            rust: if prewarm_enabled {
                WarmSlotState::Cold
            } else {
                WarmSlotState::Disabled {
                    reason: DisabledReason::Preference,
                }
            },
            attached: Vec::new(),
            prewarm_enabled,
            timing: None,
        };
        let (state_tx, state) = watch::channel(initial);
        let spawner = Arc::new(spawner);
        let actor = Actor {
            spawner: spawner.clone(),
            clock,
            me: tx.downgrade(),
            state: state_tx,
            enabled: prewarm_enabled,
            slot: if prewarm_enabled {
                Slot::Cold
            } else {
                Slot::Disabled(DisabledReason::Preference)
            },
            epoch: 0,
            last: None,
            attached: Vec::new(),
            timing: None,
            waiters: VecDeque::new(),
            closed: false,
        };
        tokio::spawn(actor.run(rx));
        let pool = Self {
            inner: Arc::new(Inner { tx, state, spawner }),
        };
        let weak = Arc::downgrade(&pool.inner);
        tokio::spawn(async move {
            let mut tick = tokio::time::interval(GC_INTERVAL);
            tick.tick().await;
            loop {
                tick.tick().await;
                let Some(inner) = weak.upgrade() else { break };
                Self { inner }.gc_tick().await;
            }
        });
        pool
    }

    async fn ask<T>(&self, msg: impl FnOnce(oneshot::Sender<T>) -> Msg<S::Kernel>) -> Result<T> {
        let (reply, answer) = oneshot::channel();
        self.inner
            .tx
            .send(msg(reply))
            .await
            .map_err(|_| stopped())?;
        answer.await.map_err(|_| stopped())
    }

    /// The pool as of the last change.
    pub fn state(&self) -> PoolStateDto {
        self.inner.state.borrow().clone()
    }

    /// Wakes on every change of [`KernelPool::state`].
    pub fn subscribe(&self) -> watch::Receiver<PoolStateDto> {
        self.inner.state.clone()
    }

    /// Applies the prewarm rules: starts warming a Rust kernel in the background when they ask for one.
    pub async fn prewarm(&self, req: PrewarmRequest) {
        match self.ask(|reply| Msg::Prewarm { req, reply }).await {
            Ok(evicted) => stop_all(evicted).await,
            Err(e) => tracing::warn!("prewarm skipped: {e}"),
        }
    }

    /// Switches prewarming on or off. Off stops the warm slot; on re-applies the last prewarm request.
    pub async fn set_prewarm_enabled(&self, enabled: bool) {
        match self.ask(|reply| Msg::SetEnabled { enabled, reply }).await {
            Ok(evicted) => stop_all(evicted).await,
            Err(e) => tracing::warn!("could not change the prewarm preference: {e}"),
        }
    }

    /// A kernel of `language` for the notebook, started with the notebook's secrets. Without secrets, a Rust
    /// kernel comes from the warm slot when there is one (waiting for it if it is warming); a kernel is never
    /// shared between two notebooks, and one started with secrets never comes from the slot.
    pub async fn acquire(&self, req: AcquireRequest) -> Result<Arc<S::Kernel>> {
        let info = ClaimInfo {
            language: req.language.clone(),
            notebook_id: req.notebook_id.clone(),
            has_secrets: !req.env.is_empty(),
        };
        match self.ask(|reply| Msg::Claim { info, reply }).await? {
            Claim::Slot(kernel) => return Ok(kernel),
            Claim::Closed => return Err(stopped()),
            Claim::Spawn => {}
        }
        let kernel = Arc::new(
            self.inner
                .spawner
                .spawn(SpawnRequest {
                    language: req.language.clone(),
                    env: req.env,
                    extra_env: req.extra_env,
                })
                .await?,
        );
        let attached = self
            .ask(|reply| Msg::Attach {
                notebook_id: req.notebook_id,
                language: req.language,
                kernel: kernel.clone(),
                reply,
            })
            .await
            .unwrap_or(false);
        if !attached {
            kernel.stop().await;
            return Err(stopped());
        }
        Ok(kernel)
    }

    /// Forgets a kernel handed out by [`KernelPool::acquire`] and stops it.
    pub async fn release(&self, kernel: &Arc<S::Kernel>) {
        let _ = self
            .ask(|reply| Msg::Detach {
                kernel: kernel.clone(),
                reply,
            })
            .await;
        kernel.stop().await;
    }

    /// Records how long a user's cell took on `kernel`. Only the first cell of a Rust kernel handed to a notebook counts,
    /// as `first_user_cell_ms`.
    pub async fn note_user_cell(&self, kernel: &Arc<S::Kernel>, ms: u64) {
        let _ = self
            .ask(|reply| Msg::NoteCell {
                kernel: kernel.clone(),
                ms,
                reply,
            })
            .await;
    }

    /// The workspace's trust changed: re-applies the last prewarm request with it, so a slot disabled as
    /// untrusted warms up once the workspace is trusted, and a warm slot is stopped when trust is withdrawn.
    /// Does nothing before the first prewarm request.
    pub async fn set_trusted(&self, trusted: bool) {
        match self.ask(|reply| Msg::SetTrusted { trusted, reply }).await {
            Ok(evicted) => stop_all(evicted).await,
            Err(e) => tracing::warn!("could not apply the trust change: {e}"),
        }
    }

    /// Stops a warm slot that has waited longer than [`WARM_TTL_MS`]. Runs every [`GC_INTERVAL`].
    pub async fn gc_tick(&self) {
        if let Ok(evicted) = self.ask(|reply| Msg::Gc { reply }).await {
            stop_all(evicted).await;
        }
    }

    /// Runs `purge`, which empties EvCxR's compile cache, as one serialized step: nothing starts a cell or hands out a kernel while it runs.
    /// Returns what `purge` returns, or why it was refused.
    pub async fn purge_cache(
        &self,
        purge: impl FnOnce() -> std::result::Result<u64, String> + Send + 'static,
    ) -> std::result::Result<u64, String> {
        self.ask(|reply| Msg::Purge {
            job: Box::new(purge),
            reply,
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// Stops every kernel the pool owns, warm or handed out: each gets `grace` to exit, then the process group of
    /// whatever is left is killed. The pool takes no more work afterwards.
    pub async fn shutdown(&self, grace: Duration) {
        let kernels = self
            .ask(|reply| Msg::Shutdown { reply })
            .await
            .unwrap_or_default();
        let mut stops = JoinSet::new();
        for kernel in &kernels {
            let kernel = kernel.clone();
            stops.spawn(async move { kernel.stop().await });
        }
        let _ =
            tokio::time::timeout(grace, async { while stops.join_next().await.is_some() {} }).await;
        for kernel in &kernels {
            kernel.kill();
        }
    }
}
