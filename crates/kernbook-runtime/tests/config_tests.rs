//! The Rust kernel's environment and warm-up cells.
#![allow(clippy::unwrap_used)]

use kernbook_runtime::evcxr_config::{KERNEL_ENV, WARMUP_CELLS};
use kernbook_runtime::spawner::spawn_env;
use zeroize::Zeroizing;

#[test]
fn the_rust_kernel_env_is_exactly_the_two_cargo_profile_settings() {
    assert_eq!(
        KERNEL_ENV,
        [
            ("CARGO_PROFILE_DEV_DEBUG", "false"),
            ("CARGO_PROFILE_DEV_INCREMENTAL", "true"),
        ]
    );
    let env = spawn_env("rust", &[]);
    assert_eq!(env, KERNEL_ENV);
    for forbidden in ["RUSTFLAGS", "CARGO_INCREMENTAL", "RUSTC_WRAPPER", "SCCACHE"] {
        assert!(
            env.iter().all(|(k, _)| !k.contains(forbidden)),
            "{forbidden}"
        );
    }
}

#[test]
fn only_rust_gets_the_cargo_settings_and_secrets_go_to_every_kernel() {
    let secrets = vec![("API_KEY".to_string(), Zeroizing::new("s3cret".to_string()))];
    assert_eq!(spawn_env("python3", &secrets), [("API_KEY", "s3cret")]);

    let rust = spawn_env("rust", &secrets);
    assert_eq!(rust[0], ("API_KEY", "s3cret"));
    assert_eq!(&rust[1..], KERNEL_ENV);
}

#[test]
fn the_cargo_guard_wins_over_a_secret_of_the_same_name() {
    let secrets = vec![(
        "CARGO_PROFILE_DEV_INCREMENTAL".to_string(),
        Zeroizing::new("false".to_string()),
    )];
    let env = spawn_env("rust", &secrets);
    // `Command::envs` applies them in order, so the last one is the one the kernel sees.
    let last = env
        .iter()
        .rev()
        .find(|(k, _)| *k == "CARGO_PROFILE_DEV_INCREMENTAL");
    assert_eq!(last, Some(&("CARGO_PROFILE_DEV_INCREMENTAL", "true")));
}

#[test]
fn the_warmup_is_the_cache_directive_then_one_trivial_cell() {
    assert_eq!(WARMUP_CELLS, [":cache 500", "let _ = 0;"]);
}
