//! The warm-kernel pool, driven with a fake clock and fake kernels: no process is started.
#![allow(clippy::unwrap_used)]

mod common;

use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::sync::atomic::Ordering::SeqCst;
use std::time::Duration;

use common::{FakeClock, FakeKernel, FakeSpawner, pool, rust_notebook, wait_rust};
use kernbook_runtime::pool::{
    AcquireRequest, DisabledReason, PrewarmRequest, WARM_TTL_MS, WarmSlotState,
};
use zeroize::Zeroizing;

fn acquire(language: &str, notebook: &str) -> AcquireRequest {
    AcquireRequest {
        language: language.into(),
        notebook_id: notebook.into(),
        env: Vec::new(),
        extra_env: Vec::new(),
    }
}

fn with_secret(mut req: AcquireRequest) -> AcquireRequest {
    req.env
        .push(("API_KEY".into(), Zeroizing::new("s3cret".into())));
    req
}

fn is_warm(s: &WarmSlotState) -> bool {
    matches!(s, WarmSlotState::Warm { .. })
}

#[tokio::test]
async fn a_rust_notebook_warms_a_neutral_kernel_with_the_warmup_cells() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::gated(&clock);
    let pool = pool(&spawner, &clock, true);

    pool.prewarm(rust_notebook()).await;
    assert_eq!(pool.state().rust, WarmSlotState::Warming);

    spawner.open_gate();
    let state = wait_rust(&pool, is_warm).await;

    let kernels = spawner.kernels();
    assert_eq!(kernels.len(), 1);
    assert_eq!(kernels[0].0.language, "rust");
    assert!(
        kernels[0].0.env_keys.is_empty(),
        "the neutral slot carries no secrets"
    );
    assert_eq!(kernels[0].ran(), [":cache 500", "let _ = 0;"]);
    assert_eq!(
        state.rust,
        WarmSlotState::Warm {
            warmed_at_ms: 1_000_000 + 2400 + 2 * 330
        }
    );
    let timing = state.timing.unwrap();
    assert_eq!(timing.spawn_to_ready_ms, Some(2400));
    assert_eq!(timing.warmup_cell_ms, Some(660));
    assert_eq!(timing.first_user_cell_ms, None);
}

#[tokio::test]
async fn prewarm_twice_does_not_start_a_second_kernel() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);

    pool.prewarm(rust_notebook()).await;
    wait_rust(&pool, is_warm).await;
    pool.prewarm(rust_notebook()).await;

    assert_eq!(spawner.kernels().len(), 1);
}

#[tokio::test]
async fn an_empty_workspace_gets_one_standby_slot_only_when_rust_was_used_recently() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);
    let idle = PrewarmRequest {
        notebook_languages: Vec::new(),
        trusted: true,
        rust_available: true,
        rust_recently_used: false,
    };

    pool.prewarm(idle.clone()).await;
    assert_eq!(pool.state().rust, WarmSlotState::Cold);

    pool.prewarm(PrewarmRequest {
        rust_recently_used: true,
        ..idle
    })
    .await;
    wait_rust(&pool, is_warm).await;
    assert_eq!(spawner.kernels().len(), 1);
}

#[tokio::test]
async fn a_notebook_without_rust_cells_warms_nothing() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);

    pool.prewarm(PrewarmRequest {
        notebook_languages: vec!["python3".into(), "sql".into()],
        rust_recently_used: true,
        ..rust_notebook()
    })
    .await;

    assert_eq!(pool.state().rust, WarmSlotState::Cold);
    assert!(spawner.kernels().is_empty());
}

#[tokio::test]
async fn prewarm_is_disabled_by_preference_untrusted_workspace_or_missing_rust() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let disabled = |reason| WarmSlotState::Disabled { reason };

    let off = pool(&spawner, &clock, false);
    assert_eq!(off.state().rust, disabled(DisabledReason::Preference));
    assert!(!off.state().prewarm_enabled);
    off.prewarm(rust_notebook()).await;
    assert_eq!(off.state().rust, disabled(DisabledReason::Preference));

    let on = pool(&spawner, &clock, true);
    on.prewarm(PrewarmRequest {
        trusted: false,
        ..rust_notebook()
    })
    .await;
    assert_eq!(on.state().rust, disabled(DisabledReason::Untrusted));
    on.prewarm(PrewarmRequest {
        rust_available: false,
        ..rust_notebook()
    })
    .await;
    assert_eq!(on.state().rust, disabled(DisabledReason::RustMissing));

    // Conditions that now hold lift the block.
    on.prewarm(rust_notebook()).await;
    wait_rust(&on, is_warm).await;
    assert_eq!(
        spawner.kernels().len(),
        1,
        "only the last request warmed a kernel"
    );
}

#[tokio::test]
async fn switching_the_preference_off_stops_the_warm_kernel_and_on_warms_again() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);
    pool.prewarm(rust_notebook()).await;
    wait_rust(&pool, is_warm).await;

    pool.set_prewarm_enabled(false).await;
    assert_eq!(
        pool.state().rust,
        WarmSlotState::Disabled {
            reason: DisabledReason::Preference
        }
    );
    assert!(spawner.kernels()[0].stopped());

    pool.set_prewarm_enabled(true).await;
    wait_rust(&pool, is_warm).await;
    assert_eq!(spawner.kernels().len(), 2, "the last request is replayed");
}

#[tokio::test]
async fn disabling_while_warming_discards_the_kernel_that_comes_up() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::gated(&clock);
    let pool = pool(&spawner, &clock, true);
    pool.prewarm(rust_notebook()).await;

    pool.set_prewarm_enabled(false).await;
    spawner.open_gate();
    tokio::time::sleep(Duration::from_millis(50)).await;

    assert_eq!(
        pool.state().rust,
        WarmSlotState::Disabled {
            reason: DisabledReason::Preference
        }
    );
}

#[tokio::test]
async fn a_failed_warmup_leaves_the_slot_cold_and_stops_the_kernel() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    spawner.0.fail_cells.store(true, SeqCst);
    let pool = pool(&spawner, &clock, true);

    pool.prewarm(rust_notebook()).await;
    wait_rust(&pool, |s| *s == WarmSlotState::Cold).await;

    assert!(spawner.kernels()[0].stopped());
}

#[tokio::test]
async fn a_notebook_without_secrets_takes_the_warm_kernel() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);
    pool.prewarm(rust_notebook()).await;
    wait_rust(&pool, is_warm).await;

    let kernel = pool.acquire(acquire("rust", "a.md")).await.unwrap();

    assert_eq!(spawner.kernels().len(), 1, "no second kernel was started");
    assert!(Arc::ptr_eq(&kernel.0, &spawner.kernels()[0].0));
    let state = pool.state();
    assert_eq!(state.rust, WarmSlotState::Cold);
    assert_eq!(state.attached.len(), 1);
    assert_eq!(state.attached[0].notebook_id, "a.md");

    // Only the first cell on the handed-out kernel is the "first user cell".
    pool.note_user_cell(&kernel, 480).await;
    pool.note_user_cell(&kernel, 5000).await;
    let timing = pool.state().timing.unwrap();
    assert_eq!(timing.first_user_cell_ms, Some(480));
    assert_eq!(timing.first_user_from_warm_slot, Some(true));
}

#[tokio::test]
async fn a_notebook_with_secrets_never_reuses_the_neutral_slot() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);
    pool.prewarm(rust_notebook()).await;
    wait_rust(&pool, is_warm).await;
    let neutral = spawner.kernels()[0].clone();

    let kernel = pool
        .acquire(with_secret(acquire("rust", "a.md")))
        .await
        .unwrap();

    let kernels = spawner.kernels();
    assert_eq!(kernels.len(), 2, "a dedicated kernel was started");
    assert!(neutral.0.env_keys.is_empty());
    assert_eq!(kernels[1].0.env_keys, ["API_KEY"]);
    assert!(
        Arc::ptr_eq(&kernel.0, &kernels[1].0),
        "the notebook got the dedicated one"
    );
    assert!(!neutral.stopped() && !neutral.killed());
    assert!(
        is_warm(&pool.state().rust),
        "the neutral slot is still warm for the next notebook"
    );

    pool.note_user_cell(&kernel, 1500).await;
    assert_eq!(
        pool.state().timing.unwrap().first_user_from_warm_slot,
        Some(false)
    );
}

#[tokio::test]
async fn a_kernel_is_never_shared_by_two_notebooks() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);
    pool.prewarm(rust_notebook()).await;
    wait_rust(&pool, is_warm).await;

    let a = pool.acquire(acquire("rust", "a.md")).await.unwrap();
    let b = pool.acquire(acquire("rust", "b.md")).await.unwrap();

    assert!(!Arc::ptr_eq(&a.0, &b.0));
    assert_eq!(spawner.kernels().len(), 2);
    let attached = pool.state().attached;
    assert_eq!(attached.len(), 2);
    assert_eq!(attached[0].notebook_id, "a.md");
    assert_eq!(attached[1].notebook_id, "b.md");
}

#[tokio::test]
async fn other_languages_are_started_on_demand_and_tracked() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);

    let python = pool.acquire(acquire("python3", "a.md")).await.unwrap();

    assert_eq!(python.0.language, "python3");
    assert_eq!(pool.state().attached[0].language, "python3");
    pool.release(&python).await;
    assert!(python.stopped());
    assert!(pool.state().attached.is_empty());
}

#[tokio::test]
async fn an_acquire_while_the_slot_warms_waits_for_it() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::gated(&clock);
    let pool = pool(&spawner, &clock, true);
    pool.prewarm(rust_notebook()).await;

    let waiting = tokio::spawn({
        let pool = pool.clone();
        async move { pool.acquire(acquire("rust", "a.md")).await.unwrap() }
    });
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert!(!waiting.is_finished());

    spawner.open_gate();
    let kernel = waiting.await.unwrap();

    assert_eq!(
        spawner.kernels().len(),
        1,
        "the warming kernel was used, none was added"
    );
    assert_eq!(kernel.ran(), [":cache 500", "let _ = 0;"]);
}

#[tokio::test]
async fn a_warm_slot_unused_for_five_minutes_is_stopped_on_the_gc_tick() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);
    pool.prewarm(rust_notebook()).await;
    wait_rust(&pool, is_warm).await;
    let kernel = spawner.kernels()[0].clone();

    clock.advance(WARM_TTL_MS - 1);
    pool.gc_tick().await;
    assert!(is_warm(&pool.state().rust));
    assert!(!kernel.stopped());

    clock.advance(1);
    pool.gc_tick().await;
    assert_eq!(pool.state().rust, WarmSlotState::Cold);
    assert!(kernel.stopped());
}

#[tokio::test]
async fn gc_leaves_kernels_handed_to_notebooks_alone() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);
    let kernel = pool.acquire(acquire("rust", "a.md")).await.unwrap();

    clock.advance(10 * WARM_TTL_MS);
    pool.gc_tick().await;

    assert!(!kernel.stopped());
    assert_eq!(pool.state().attached.len(), 1);
}

#[tokio::test]
async fn shutdown_stops_every_kernel_and_kills_one_that_hangs() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);
    pool.prewarm(rust_notebook()).await;
    wait_rust(&pool, is_warm).await;
    let python = pool.acquire(acquire("python3", "b.md")).await.unwrap();
    spawner.0.hang_on_stop.store(true, SeqCst);
    let hanging = pool
        .acquire(with_secret(acquire("rust", "a.md")))
        .await
        .unwrap();

    pool.shutdown(Duration::from_millis(100)).await;

    assert!(
        hanging.killed() && !hanging.stopped(),
        "a kernel that ignores the stop is killed after the grace period"
    );
    assert!(
        spawner.kernels()[0].stopped(),
        "the warm kernel was stopped"
    );
    assert!(python.stopped());
    assert!(pool.state().attached.is_empty());
    assert_eq!(pool.state().rust, WarmSlotState::Cold);
    assert!(
        pool.acquire(acquire("rust", "c.md")).await.is_err(),
        "a closed pool starts nothing"
    );
}

#[tokio::test]
async fn a_cache_purge_is_refused_while_the_slot_warms_or_a_rust_cell_runs() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::gated(&clock);
    let pool = pool(&spawner, &clock, true);
    let ran = Arc::new(AtomicBool::new(false));
    let job = |ran: &Arc<AtomicBool>| {
        let ran = ran.clone();
        move || {
            ran.store(true, SeqCst);
            Ok(1)
        }
    };

    pool.prewarm(rust_notebook()).await;
    assert!(pool.purge_cache(job(&ran)).await.is_err(), "warming");
    spawner.open_gate();
    wait_rust(&pool, is_warm).await;

    let busy = pool
        .acquire(with_secret(acquire("rust", "a.md")))
        .await
        .unwrap();
    busy.0.busy.store(true, SeqCst);
    assert!(
        pool.purge_cache(job(&ran)).await.is_err(),
        "a cell is running"
    );

    assert!(!ran.load(SeqCst), "a refused purge never touches the cache");
    assert!(
        is_warm(&pool.state().rust),
        "a refusal leaves the warm kernel alone"
    );
    assert!(!spawner.kernels()[0].stopped());
}

#[tokio::test]
async fn a_cache_purge_stops_the_idle_warm_slot_first_and_leaves_notebook_kernels_running() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);
    pool.prewarm(rust_notebook()).await;
    wait_rust(&pool, is_warm).await;
    let slot = spawner.kernels()[0].clone();
    let notebook = pool
        .acquire(with_secret(acquire("rust", "a.md")))
        .await
        .unwrap();

    let slot_stopped_before_the_purge = Arc::new(AtomicBool::new(false));
    let seen = slot_stopped_before_the_purge.clone();
    let slot_in_job = slot.clone();
    let freed = pool
        .purge_cache(move || {
            seen.store(slot_in_job.stopped(), SeqCst);
            Ok(4096)
        })
        .await
        .unwrap();

    assert_eq!(freed, 4096);
    assert!(slot_stopped_before_the_purge.load(SeqCst));
    assert_eq!(pool.state().rust, WarmSlotState::Cold);
    assert!(
        !notebook.stopped() && !notebook.killed(),
        "a notebook's idle kernel keeps its variables"
    );
    assert_eq!(pool.state().attached.len(), 1);
    assert!(!notebook.0.paused.load(SeqCst), "cells can run again");
}

#[tokio::test]
async fn a_cell_that_starts_during_a_cache_purge_waits_for_it() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);
    let kernel = pool.acquire(acquire("rust", "a.md")).await.unwrap();
    let purged = Arc::new(AtomicBool::new(false));
    let paused_during_purge = Arc::new(AtomicBool::new(false));

    let user = tokio::spawn({
        let (kernel, purged) = (FakeKernel(kernel.0.clone()), purged.clone());
        async move {
            tokio::time::sleep(Duration::from_millis(30)).await;
            kernel.start_cell().await;
            purged.load(SeqCst)
        }
    });
    let (job_purged, job_paused, job_kernel) =
        (purged.clone(), paused_during_purge.clone(), kernel.clone());
    pool.purge_cache(move || {
        job_paused.store(job_kernel.0.paused.load(SeqCst), SeqCst);
        std::thread::sleep(Duration::from_millis(150));
        job_purged.store(true, SeqCst);
        Ok(0)
    })
    .await
    .unwrap();

    assert!(paused_during_purge.load(SeqCst), "cells were held off");
    assert!(
        user.await.unwrap(),
        "the cell began only after the purge finished"
    );
}

async fn warming_pool() -> (FakeSpawner, kernbook_runtime::pool::KernelPool<FakeSpawner>) {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::gated(&clock);
    let pool = pool(&spawner, &clock, true);
    pool.prewarm(rust_notebook()).await;
    assert_eq!(pool.state().rust, WarmSlotState::Warming);
    (spawner, pool)
}

// Dropping the start in flight is what kills the kernel's process group (`Session::start` does it on drop),
// so each of these asserts the drop has happened by the time the call returns.

#[tokio::test]
async fn shutdown_while_warming_drops_the_kernel_being_started() {
    let (spawner, pool) = warming_pool().await;
    pool.shutdown(Duration::from_millis(50)).await;
    assert_eq!(spawner.0.cancelled.load(SeqCst), 1);
    assert!(spawner.kernels().is_empty());
}

#[tokio::test]
async fn disabling_while_warming_drops_the_kernel_being_started() {
    let (spawner, pool) = warming_pool().await;
    pool.set_prewarm_enabled(false).await;
    assert_eq!(spawner.0.cancelled.load(SeqCst), 1);
}

#[tokio::test]
async fn withdrawing_trust_while_warming_drops_the_kernel_being_started() {
    let (spawner, pool) = warming_pool().await;
    pool.set_trusted(false).await;
    assert_eq!(spawner.0.cancelled.load(SeqCst), 1);
    assert_eq!(
        pool.state().rust,
        WarmSlotState::Disabled {
            reason: DisabledReason::Untrusted
        }
    );
}

#[tokio::test]
async fn state_changes_are_pushed_to_subscribers() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);
    let mut rx = pool.subscribe();

    pool.prewarm(rust_notebook()).await;
    rx.changed().await.unwrap();
    assert_ne!(rx.borrow_and_update().rust, WarmSlotState::Cold);
}

#[tokio::test]
async fn first_cell_timing_follows_the_kernel_whatever_the_notebook_id() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);
    let kernel = pool.acquire(acquire("rust", "")).await.unwrap();

    pool.note_user_cell(&kernel, 700).await;

    assert_eq!(pool.state().timing.unwrap().first_user_cell_ms, Some(700));
}

#[tokio::test]
async fn trusting_the_workspace_replays_the_last_prewarm_and_distrust_stops_the_slot() {
    let clock = FakeClock::new();
    let spawner = FakeSpawner::new(&clock);
    let pool = pool(&spawner, &clock, true);

    pool.set_trusted(true).await;
    assert_eq!(
        pool.state().rust,
        WarmSlotState::Cold,
        "nothing to replay yet"
    );

    pool.prewarm(PrewarmRequest {
        trusted: false,
        ..rust_notebook()
    })
    .await;
    assert_eq!(
        pool.state().rust,
        WarmSlotState::Disabled {
            reason: DisabledReason::Untrusted
        }
    );

    pool.set_trusted(true).await;
    wait_rust(&pool, is_warm).await;

    pool.set_trusted(false).await;
    assert_eq!(
        pool.state().rust,
        WarmSlotState::Disabled {
            reason: DisabledReason::Untrusted
        }
    );
    assert!(spawner.kernels()[0].stopped());
}
