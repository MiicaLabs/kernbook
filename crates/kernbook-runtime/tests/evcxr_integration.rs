//! Real `evcxr_jupyter` gate, through the same pool path the app uses: timings, the incremental guard and
//! process cleanup. Ignored by default; run with
//! `cargo test -p kernbook-runtime --no-default-features --test evcxr_integration -- --ignored --nocapture`.
//! Needs `evcxr_jupyter` and a Rust toolchain on `PATH` or in `~/.cargo/bin`.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::HashSet;
use std::path::PathBuf;
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant};

use kernbook_core::ExecutionEvent;
use kernbook_runtime::clock::SystemClock;
use kernbook_runtime::pool::{
    AcquireRequest, KernelPool, PrewarmRequest, SHUTDOWN_GRACE, WarmSlotState,
};
use kernbook_runtime::session::Session;
use kernbook_runtime::spawner::JupyterSpawner;
use tokio::sync::Mutex;
use zeroize::Zeroizing;

/// Kernels share the shared EvCxR cache and the process table, so the tests run one at a time.
static SERIAL: Mutex<()> = Mutex::const_new(());

fn new_pool(prewarm: bool) -> KernelPool<JupyterSpawner> {
    KernelPool::new(JupyterSpawner::new(None), Arc::new(SystemClock), prewarm)
}

fn rust_acquire(env: Vec<(String, Zeroizing<String>)>) -> AcquireRequest {
    AcquireRequest {
        language: "rust".into(),
        notebook_id: "evcxr-integration".into(),
        env,
    }
}

/// Pids of every process whose command line mentions `evcxr_jupyter`.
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

fn new_pids(before: &HashSet<u32>) -> HashSet<u32> {
    evcxr_pids().difference(before).copied().collect()
}

/// Waits up to `grace` for the pids that did not exist in `before` to exit; returns the survivors.
async fn leftovers(before: &HashSet<u32>, grace: Duration) -> HashSet<u32> {
    let deadline = Instant::now() + grace;
    loop {
        let left = new_pids(before);
        if left.is_empty() || Instant::now() >= deadline {
            return left;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

struct Run {
    events: Vec<ExecutionEvent>,
    ms: u128,
}

impl Run {
    fn failed(&self) -> bool {
        self.events
            .iter()
            .any(|e| matches!(e, ExecutionEvent::Error { .. }))
    }

    fn result_text(&self) -> Option<&str> {
        self.events.iter().find_map(|e| match e {
            ExecutionEvent::ExecuteResult { data, .. } => data["text/plain"].as_str(),
            _ => None,
        })
    }
}

async fn run(session: &Session, code: &str) -> Run {
    let mut events = Vec::new();
    let started = Instant::now();
    session
        .execute(code, |e| events.push(e))
        .await
        .expect("execute");
    Run {
        events,
        ms: started.elapsed().as_millis(),
    }
}

fn init_file() -> PathBuf {
    PathBuf::from(std::env::var("HOME").expect("HOME")).join(".config/evcxr/init.evcxr")
}

/// The init file's content and modification time, `None` when it does not exist.
fn init_state() -> Option<(Vec<u8>, std::time::SystemTime)> {
    let path = init_file();
    Some((
        std::fs::read(&path).ok()?,
        std::fs::metadata(&path).ok()?.modified().ok()?,
    ))
}

/// 1000 ms on CI, 1500 ms locally; `KERNBOOK_TIMING_BUDGET_MS` overrides both.
fn first_cell_budget_ms() -> u64 {
    std::env::var("KERNBOOK_TIMING_BUDGET_MS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(if std::env::var_os("CI").is_some() {
            1000
        } else {
            1500
        })
}

#[tokio::test]
#[ignore = "needs a real evcxr_jupyter; runs nightly and on demand"]
async fn prewarmed_pool_meets_timing_gates_and_leaves_no_process() {
    let _serial = SERIAL.lock().await;
    let before = evcxr_pids();
    let init_before = init_state();

    let pool = new_pool(true);
    let mut state = pool.subscribe();
    pool.prewarm(PrewarmRequest {
        notebook_languages: vec!["rust".into()],
        trusted: true,
        rust_available: true,
        rust_recently_used: true,
    })
    .await;
    tokio::time::timeout(
        Duration::from_secs(60),
        state.wait_for(|s| matches!(s.rust, WarmSlotState::Warm { .. })),
    )
    .await
    .expect("the Rust slot never became Warm")
    .expect("pool state channel closed");

    let kernel = pool.acquire(rust_acquire(Vec::new())).await.unwrap();
    let first = run(&kernel, "1 + 1").await;
    assert!(!first.failed(), "1 + 1 failed: {:?}", first.events);
    assert_eq!(first.result_text(), Some("2"));
    pool.note_user_cell(&kernel, u64::try_from(first.ms).unwrap())
        .await;

    // Informational only: a typed `let` plus an iterator costs 1.6 to 2.0 s in evcxr whatever the warmup.
    let realistic = run(
        &kernel,
        "let v: Vec<u32> = (0..1000).collect(); v.iter().sum::<u32>()",
    )
    .await;

    let timing = pool.state().timing.expect("the pool recorded no timing");
    println!(
        "spawn_to_ready_ms={:?} warmup_cell_ms={:?} first_user_cell_ms={:?} from_warm_slot={:?} realistic_vec_cell_ms={} (informational)",
        timing.spawn_to_ready_ms,
        timing.warmup_cell_ms,
        timing.first_user_cell_ms,
        timing.first_user_from_warm_slot,
        realistic.ms
    );

    pool.shutdown(SHUTDOWN_GRACE).await;
    let left = leftovers(&before, Duration::from_secs(3)).await;
    assert!(
        left.is_empty(),
        "evcxr_jupyter pids left after shutdown: {left:?}"
    );
    assert_eq!(
        init_state(),
        init_before,
        "~/.config/evcxr/init.evcxr was created or changed"
    );

    assert_eq!(timing.first_user_from_warm_slot, Some(true));
    let budget = first_cell_budget_ms();
    let first_user = timing.first_user_cell_ms.unwrap();
    assert!(
        first_user < budget,
        "first_user_cell_ms {first_user} >= {budget}"
    );
    let spawn = timing.spawn_to_ready_ms.unwrap();
    assert!(spawn < 5000, "spawn_to_ready_ms {spawn}");
    let warmup = timing.warmup_cell_ms.unwrap();
    assert!(warmup < 3000, "warmup_cell_ms {warmup}");
}

/// With `[profile.dev] incremental = false` in the user's cargo config, `:cache N` alone breaks the kernel
/// (`dlsym failed`, exit 99 on every later cell). The incremental override the spawner adds must prevent it.
#[tokio::test]
#[ignore = "needs a real evcxr_jupyter; runs nightly and on demand"]
async fn cache_command_survives_incremental_false_cargo_config() {
    let _serial = SERIAL.lock().await;
    let before = evcxr_pids();
    let cargo_home = tempfile::tempdir().unwrap();
    std::fs::write(
        cargo_home.path().join("config.toml"),
        "[profile.dev]\nincremental = false\n",
    )
    .unwrap();
    let home = cargo_home.path().to_string_lossy().into_owned();

    // A kernel started with environment variables never comes from the warm slot, so this spawns fresh.
    let pool = new_pool(false);
    let kernel = pool
        .acquire(rust_acquire(vec![(
            "CARGO_HOME".into(),
            Zeroizing::new(home),
        )]))
        .await
        .unwrap();
    let cache = run(&kernel, ":cache 500").await;
    assert!(!cache.failed(), ":cache 500 failed: {:?}", cache.events);
    let bind = run(&kernel, "let a = 40;").await;
    assert!(
        !bind.failed(),
        "cell after :cache failed: {:?}",
        bind.events
    );
    let sum = run(&kernel, "a + 2").await;
    assert_eq!(sum.result_text(), Some("42"), "{:?}", sum.events);

    pool.shutdown(SHUTDOWN_GRACE).await;
    let left = leftovers(&before, Duration::from_secs(3)).await;
    assert!(
        left.is_empty(),
        "evcxr_jupyter pids left after shutdown: {left:?}"
    );
}

/// A cell that never ends keeps the worker alive; killing only the kernel would orphan it with parent 1.
#[tokio::test]
#[ignore = "needs a real evcxr_jupyter; runs nightly and on demand"]
async fn shutdown_during_a_busy_cell_leaves_no_kernel_or_worker() {
    let _serial = SERIAL.lock().await;
    let before = evcxr_pids();

    let pool = new_pool(false);
    let kernel = pool.acquire(rust_acquire(Vec::new())).await.unwrap();
    let busy = {
        let kernel = kernel.clone();
        tokio::spawn(async move { kernel.execute("loop {}", |_| {}).await })
    };

    // Kernel plus worker: the worker only exists once the cell runs.
    let deadline = Instant::now() + Duration::from_secs(30);
    while new_pids(&before).len() < 2 || !kernel.is_busy() {
        assert!(
            Instant::now() < deadline,
            "the loop cell never started a worker: {:?}",
            new_pids(&before)
        );
        tokio::time::sleep(Duration::from_millis(100)).await;
    }

    pool.shutdown(SHUTDOWN_GRACE).await;
    let left = leftovers(&before, Duration::from_secs(5)).await;
    busy.abort();
    assert!(
        left.is_empty(),
        "kernel or worker survived a shutdown during a busy cell: {left:?}"
    );
}
