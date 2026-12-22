//! What the pool needs from a kernel and from whatever launches one, so the pool can be tested with fakes.

use std::future::Future;
use std::path::PathBuf;

use zeroize::Zeroizing;

use crate::session::Session;
use crate::{Error, Result, evcxr_config, kernels::KernelSearch};

/// Keeps a kernel from starting cells until it is dropped.
pub struct Pause {
    _guard: Box<dyn Send>,
}

impl Pause {
    pub fn new(guard: impl Send + 'static) -> Self {
        Self {
            _guard: Box::new(guard),
        }
    }
}

/// A kernel the pool can keep warm, hand out and stop.
pub trait PooledKernel: Send + Sync + 'static {
    /// Runs `code` as housekeeping (not in the kernel's history); an error the cell reports is returned.
    fn run_silent(&self, code: &str) -> impl Future<Output = Result<()>> + Send;
    fn is_alive(&self) -> impl Future<Output = bool> + Send;
    /// Holds off new cells on this kernel while the guard lives; `None` while a cell is running.
    fn try_pause(&self) -> Option<Pause>;
    /// Asks the kernel to exit and waits for it, forcing it after a short grace period.
    fn stop(&self) -> impl Future<Output = ()> + Send;
    /// Kills the kernel's whole process group at once. Best effort, never waits.
    fn kill(&self);
}

/// The kernel to start. `env` holds the user's secrets for that kernel, passed only as `Command` envs.
pub struct SpawnRequest {
    /// Kernelspec name, e.g. `rust` or `python3`.
    pub language: String,
    pub env: Vec<(String, Zeroizing<String>)>,
    /// Non-secret environment for the notebook's package directories, applied after secrets.
    pub extra_env: Vec<(String, String)>,
}

pub trait KernelSpawner: Send + Sync + 'static {
    type Kernel: PooledKernel;

    /// Starts a kernel and returns once it answers `kernel_info_request`.
    fn spawn(&self, req: SpawnRequest) -> impl Future<Output = Result<Self::Kernel>> + Send;
}

/// Starts real Jupyter kernels from the kernelspecs on this machine, plus the app's managed `kernels` folder.
pub struct JupyterSpawner {
    managed_dir: Option<PathBuf>,
}

impl JupyterSpawner {
    pub fn new(managed_dir: Option<PathBuf>) -> Self {
        Self { managed_dir }
    }
}

impl KernelSpawner for JupyterSpawner {
    type Kernel = Session;

    async fn spawn(&self, req: SpawnRequest) -> Result<Session> {
        let (name, dir) = (req.language.clone(), self.managed_dir.clone());
        let spec = tokio::task::spawn_blocking(move || {
            let search = KernelSearch::new();
            match dir {
                Some(dir) => search.with_managed_dir(dir),
                None => search,
            }
            .spec(&name)
        })
        .await
        .map_err(|e| Error::Kernel(e.to_string()))?
        .or_else(|| builtin_spec(&req.language))
        .ok_or_else(|| Error::NotInstalled(req.language.clone()))?;
        let spec = with_package_cwd(spec, &req.language, &req.extra_env);
        Session::start(
            &req.language,
            spec,
            &spawn_env_with_extra(&req.language, &req.env, &req.extra_env),
        )
        .await
    }
}

/// The Deno kernel resolves bare imports from the `deno.json` of its working folder, so it starts in the
/// folder of the notebook's JavaScript packages when it has any.
fn with_package_cwd(
    mut spec: serde_json::Value,
    language: &str,
    extra: &[(String, String)],
) -> serde_json::Value {
    if language == crate::deno::KERNEL
        && let Some((_, dir)) = extra.iter().find(|(k, _)| k == crate::packages::JS_DIR_ENV)
        && std::path::Path::new(dir).is_dir()
        && let Some(object) = spec.as_object_mut()
    {
        object.insert("cwd".into(), dir.clone().into());
    }
    spec
}

/// The kernelspec of a kernel the app knows how to launch without any registered spec: `deno` and `gonb`.
fn builtin_spec(name: &str) -> Option<serde_json::Value> {
    match name {
        crate::deno::KERNEL => crate::deno::kernelspec(),
        crate::go::KERNEL => crate::go::kernelspec(),
        _ => None,
    }
}

/// The environment a `language` kernel starts with: the caller's secrets, then, for Rust, EvCxR's
/// settings, which win over a secret of the same name.
pub fn spawn_env<'a>(
    language: &str,
    secrets: &'a [(String, Zeroizing<String>)],
) -> Vec<(&'a str, &'a str)> {
    spawn_env_with_extra(language, secrets, &[])
}

/// Like [`spawn_env`], then the notebook's package environment (Python `PYTHONPATH`, Deno config, Go caches).
pub fn spawn_env_with_extra<'a>(
    language: &str,
    secrets: &'a [(String, Zeroizing<String>)],
    extra: &'a [(String, String)],
) -> Vec<(&'a str, &'a str)> {
    let mut env: Vec<_> = secrets
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect();
    if language == "rust" {
        env.extend(evcxr_config::KERNEL_ENV);
    }
    env.extend(extra.iter().map(|(k, v)| (k.as_str(), v.as_str())));
    env
}

impl PooledKernel for Session {
    async fn run_silent(&self, code: &str) -> Result<()> {
        match self.execute_quiet(code).await? {
            Some(failure) => Err(Error::Kernel(failure)),
            None => Ok(()),
        }
    }

    async fn is_alive(&self) -> bool {
        Session::is_alive(self).await
    }

    fn try_pause(&self) -> Option<Pause> {
        Session::try_pause(self)
    }

    async fn stop(&self) {
        Session::stop(self).await;
    }

    fn kill(&self) {
        self.kill_group();
    }
}
