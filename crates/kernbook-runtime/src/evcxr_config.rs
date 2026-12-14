//! How the Rust kernel (`evcxr_jupyter`) is configured by the app: its extra environment, its warm-up
//! cells and the folder of EvCxR's shared compile cache. Nothing here writes `~/.config/evcxr/init.evcxr`.

use std::path::{Path, PathBuf};

/// Environment added to every Rust kernel, through `Command::envs` only.
/// - `CARGO_PROFILE_DEV_DEBUG=false` is hygiene: `RUSTFLAGS=-C debuginfo=0` is ignored by EvCxR's inner cargo.
/// - `CARGO_PROFILE_DEV_INCREMENTAL=true` is a guard: with `[profile.dev] incremental = false` in the user's
///   cargo config, `:cache N` breaks the kernel and every later cell fails with `dlsym failed`.
///
/// `CARGO_INCREMENTAL` (crashes EvCxR at startup), `RUSTFLAGS` and `RUSTC_WRAPPER` are deliberately left alone.
pub const KERNEL_ENV: [(&str, &str); 2] = [
    ("CARGO_PROFILE_DEV_DEBUG", "false"),
    ("CARGO_PROFILE_DEV_INCREMENTAL", "true"),
];

/// Cells a new Rust kernel runs before it is called warm: size the dependency cache, then compile once.
pub const WARMUP_CELLS: [&str; 2] = [":cache 500", "let _ = 0;"];

/// Name of EvCxR's cache folder inside the platform cache directory.
pub const CACHE_DIR_NAME: &str = "evcxr";

/// The compile cache every EvCxR kernel of this user shares: `~/Library/Caches/evcxr` on macOS,
/// `$XDG_CACHE_HOME/evcxr` or `~/.cache/evcxr` elsewhere.
pub fn shared_cache_dir() -> Option<PathBuf> {
    cache_dir_from(
        std::env::var_os("HOME").as_deref().map(Path::new),
        std::env::var_os("XDG_CACHE_HOME").as_deref().map(Path::new),
    )
}

fn cache_dir_from(home: Option<&Path>, xdg: Option<&Path>) -> Option<PathBuf> {
    let base = if cfg!(target_os = "macos") {
        home?.join("Library/Caches")
    } else {
        match xdg.filter(|p| p.is_absolute()) {
            Some(xdg) => xdg.to_path_buf(),
            None => home?.join(".cache"),
        }
    };
    Some(base.join(CACHE_DIR_NAME))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_cache_dir_is_the_platform_cache_dir_plus_evcxr() {
        let home = Path::new("/home/u");
        let dir = cache_dir_from(Some(home), Some(Path::new("/xdg"))).unwrap_or_default();
        if cfg!(target_os = "macos") {
            assert_eq!(dir, Path::new("/home/u/Library/Caches/evcxr"));
        } else {
            assert_eq!(dir, Path::new("/xdg/evcxr"));
            let fallback = cache_dir_from(Some(home), None).unwrap_or_default();
            assert_eq!(fallback, Path::new("/home/u/.cache/evcxr"));
        }
        assert_eq!(cache_dir_from(None, None), None);
    }
}
