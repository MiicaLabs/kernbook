//! Fakes shared by the pool tests: a clock that only moves when told to, and kernels that never start a process.
#![allow(dead_code, clippy::unwrap_used, clippy::expect_used)]

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering::SeqCst};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use kernbook_runtime::clock::Clock;
use kernbook_runtime::pool::{KernelPool, PoolStateDto, PrewarmRequest, WarmSlotState};
use kernbook_runtime::spawner::{KernelSpawner, Pause, PooledKernel, SpawnRequest};
use kernbook_runtime::{Error, Result};
use tokio::sync::Semaphore;

pub struct FakeClock(AtomicU64);

impl FakeClock {
    pub fn new() -> Arc<Self> {
        Arc::new(Self(AtomicU64::new(1_000_000)))
    }

    pub fn advance(&self, ms: u64) {
        self.0.fetch_add(ms, SeqCst);
    }
}

impl Clock for FakeClock {
    fn now_ms(&self) -> u64 {
        self.0.load(SeqCst)
    }
}

pub struct KernelData {
    pub language: String,
    /// Names, never values, of the environment the kernel was spawned with.
    pub env_keys: Vec<String>,
    pub ran: Mutex<Vec<String>>,
    pub stopped: AtomicBool,
    pub killed: AtomicBool,
    /// A cell is running.
    pub busy: AtomicBool,
    /// The pool is holding off new cells.
    pub paused: AtomicBool,
    pub hang_on_stop: bool,
    fail_cells: bool,
    cell_cost_ms: u64,
    clock: Arc<FakeClock>,
}

#[derive(Clone)]
pub struct FakeKernel(pub Arc<KernelData>);

impl FakeKernel {
    pub fn stopped(&self) -> bool {
        self.0.stopped.load(SeqCst)
    }

    pub fn killed(&self) -> bool {
        self.0.killed.load(SeqCst)
    }

    /// Starts a cell like a user would: waits while the pool holds cells off, then the kernel is busy.
    pub async fn start_cell(&self) {
        while self.0.paused.load(SeqCst) {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        self.0.busy.store(true, SeqCst);
    }

    pub fn ran(&self) -> Vec<String> {
        self.0.ran.lock().unwrap().clone()
    }
}

impl PooledKernel for FakeKernel {
    async fn run_silent(&self, code: &str) -> Result<()> {
        self.0.ran.lock().unwrap().push(code.to_string());
        self.0.clock.advance(self.0.cell_cost_ms);
        if self.0.fail_cells {
            return Err(Error::Kernel("cell failed".into()));
        }
        Ok(())
    }

    async fn is_alive(&self) -> bool {
        !self.stopped() && !self.killed()
    }

    fn try_pause(&self) -> Option<Pause> {
        if self.0.busy.load(SeqCst) {
            return None;
        }
        self.0.paused.store(true, SeqCst);
        Some(Pause::new(Unpause(self.0.clone())))
    }

    async fn stop(&self) {
        if self.0.hang_on_stop {
            std::future::pending::<()>().await;
        }
        self.0.stopped.store(true, SeqCst);
    }

    fn kill(&self) {
        self.0.killed.store(true, SeqCst);
    }
}

struct Unpause(Arc<KernelData>);

impl Drop for Unpause {
    fn drop(&mut self) {
        self.0.paused.store(false, SeqCst);
    }
}

/// Counts a spawn that was dropped before it finished: the real spawner kills the kernel's process group then.
struct InFlight<'a> {
    cancelled: &'a AtomicU64,
    done: bool,
}

impl Drop for InFlight<'_> {
    fn drop(&mut self) {
        if !self.done {
            self.cancelled.fetch_add(1, SeqCst);
        }
    }
}

/// Starts [`FakeKernel`]s. Clones share the same settings and the same list of kernels.
#[derive(Clone)]
pub struct FakeSpawner(pub Arc<SpawnerData>);

pub struct SpawnerData {
    pub clock: Arc<FakeClock>,
    pub spawn_cost_ms: AtomicU64,
    pub cell_cost_ms: AtomicU64,
    pub fail_spawn: AtomicBool,
    pub fail_cells: AtomicBool,
    pub hang_on_stop: AtomicBool,
    /// Spawns dropped before they finished.
    pub cancelled: AtomicU64,
    /// Every spawn takes one permit; tests that need to hold a spawn open start with none.
    pub gate: Semaphore,
    pub kernels: Mutex<Vec<FakeKernel>>,
}

impl FakeSpawner {
    pub fn new(clock: &Arc<FakeClock>) -> Self {
        Self(Arc::new(SpawnerData {
            clock: clock.clone(),
            spawn_cost_ms: AtomicU64::new(2400),
            cell_cost_ms: AtomicU64::new(330),
            fail_spawn: AtomicBool::new(false),
            fail_cells: AtomicBool::new(false),
            hang_on_stop: AtomicBool::new(false),
            cancelled: AtomicU64::new(0),
            gate: Semaphore::new(1 << 20),
            kernels: Mutex::new(Vec::new()),
        }))
    }

    /// A spawner whose spawns stay pending until [`FakeSpawner::open_gate`].
    pub fn gated(clock: &Arc<FakeClock>) -> Self {
        let spawner = Self::new(clock);
        spawner.0.gate.forget_permits(1 << 20);
        spawner
    }

    pub fn open_gate(&self) {
        self.0.gate.add_permits(1 << 20);
    }

    pub fn kernels(&self) -> Vec<FakeKernel> {
        self.0.kernels.lock().unwrap().clone()
    }
}

impl KernelSpawner for FakeSpawner {
    type Kernel = FakeKernel;

    async fn spawn(&self, req: SpawnRequest) -> Result<FakeKernel> {
        let mut flight = InFlight {
            cancelled: &self.0.cancelled,
            done: false,
        };
        self.0.gate.acquire().await.unwrap().forget();
        if self.0.fail_spawn.load(SeqCst) {
            return Err(Error::Kernel("spawn failed".into()));
        }
        self.0.clock.advance(self.0.spawn_cost_ms.load(SeqCst));
        let kernel = FakeKernel(Arc::new(KernelData {
            language: req.language,
            env_keys: req.env.iter().map(|(k, _)| k.clone()).collect(),
            ran: Mutex::new(Vec::new()),
            stopped: AtomicBool::new(false),
            killed: AtomicBool::new(false),
            busy: AtomicBool::new(false),
            paused: AtomicBool::new(false),
            hang_on_stop: self.0.hang_on_stop.load(SeqCst),
            fail_cells: self.0.fail_cells.load(SeqCst),
            cell_cost_ms: self.0.cell_cost_ms.load(SeqCst),
            clock: self.0.clock.clone(),
        }));
        self.0.kernels.lock().unwrap().push(kernel.clone());
        flight.done = true;
        Ok(kernel)
    }
}

pub fn pool(
    spawner: &FakeSpawner,
    clock: &Arc<FakeClock>,
    enabled: bool,
) -> KernelPool<FakeSpawner> {
    KernelPool::new(spawner.clone(), clock.clone(), enabled)
}

/// A prewarm request with every condition met and a Rust notebook open.
pub fn rust_notebook() -> PrewarmRequest {
    PrewarmRequest {
        notebook_languages: vec!["rust".into()],
        trusted: true,
        rust_available: true,
        rust_recently_used: false,
    }
}

/// Waits until the pool's Rust slot satisfies `want`, and returns that state.
pub async fn wait_rust(
    pool: &KernelPool<FakeSpawner>,
    want: impl Fn(&WarmSlotState) -> bool,
) -> PoolStateDto {
    let mut rx = pool.subscribe();
    let state = tokio::time::timeout(Duration::from_secs(5), rx.wait_for(|s| want(&s.rust)))
        .await
        .expect("the pool did not reach the expected state")
        .unwrap();
    state.clone()
}
