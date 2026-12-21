//! Background tasks for Go cells: `go build`, then the binary, each in its own process group.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::time::Duration;

use kernbook_core::{Dependency, DependencyLanguage};
use tokio::process::Command;
use tokio::time::timeout;

use super::runners::{BUILD_TAIL_LINES, ScratchDir, spawn_group};
use super::{
    BackgroundRunner, BackgroundTaskState, BoxFuture, LaunchContext, LogLine, RunningProcess,
    TaskSpec, wait_exit,
};
use crate::toolpath;

/// How long `goimports` may take to fix the imports before the build goes on without it.
const IMPORTS_TIMEOUT: Duration = Duration::from_secs(30);

pub struct GoRunner;

impl BackgroundRunner for GoRunner {
    fn builds(&self) -> bool {
        true
    }

    fn launch(
        &self,
        spec: TaskSpec,
        ctx: LaunchContext,
    ) -> BoxFuture<Result<RunningProcess, String>> {
        Box::pin(launch(None, spec, ctx))
    }
}

/// `// :dep <module> <version>` lines of the cell as `(module, version)`, and the code without them.
fn split_dependencies(code: &str) -> Result<(Vec<(String, String)>, String), String> {
    let (mut deps, mut body) = (Vec::new(), Vec::new());
    for line in code.lines() {
        let Some(dep) = line.trim().strip_prefix("// :dep ") else {
            body.push(line);
            continue;
        };
        let fields: Vec<&str> = dep.split_whitespace().collect();
        let [module, version] = fields[..] else {
            return Err(format!("invalid :dep directive: {dep}"));
        };
        let module_ok = module
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "./-_~".contains(c));
        if !module_ok || !version.starts_with('v') || version.contains(['"', '\\', '`']) {
            return Err(format!("invalid :dep directive: {dep}"));
        }
        deps.push((module.to_owned(), version.to_owned()));
    }
    Ok((deps, body.join("\n")))
}

/// shortcut: a cell without `func main` is wrapped whole after its leading imports, so declarations of its
/// own (`func`, `type`) need an explicit `func main`; upgrade when cells mix both.
fn main_source(body: &str) -> String {
    if body.contains("package main") {
        return body.to_owned();
    }
    if body.contains("func main") {
        return format!("package main\n\n{body}\n");
    }
    let (mut imports, mut rest, mut in_block) = (Vec::new(), Vec::new(), false);
    for line in body.lines() {
        let trimmed = line.trim_start();
        if in_block || (rest.is_empty() && trimmed.starts_with("import")) {
            in_block = if in_block {
                !trimmed.starts_with(')')
            } else {
                trimmed.starts_with("import (")
            };
            imports.push(line);
        } else {
            rest.push(line);
        }
    }
    format!(
        "package main\n\n{}\n\nfunc main() {{\n{}\n}}\n",
        imports.join("\n"),
        rest.join("\n")
    )
}

fn go_mod(module: &str, version: &str, deps: &[(String, String)]) -> String {
    let mut text = format!("module {module}\n\ngo {version}\n");
    for (name, ver) in deps {
        text.push_str(&format!("\nrequire {name} {ver}\n"));
    }
    text
}

/// What `go.mod` needs beyond the cell's own `// :dep` directives: explicit requirements and modules
/// whose version is `latest` (resolved with `go get` in the scratch module).
struct GoPlan {
    downloads: bool,
    latest: Vec<String>,
}

/// Writes `go.mod` and `main.go` into `dir`. The notebook's Go dependencies are merged with the cell's
/// `// :dep` directives, which win on a name clash.
fn write_module_plan(
    dir: &Path,
    module: &str,
    version: &str,
    code: &str,
    dependencies: &[Dependency],
) -> Result<GoPlan, String> {
    let (mut deps, body) = split_dependencies(code)?;
    let mut latest = Vec::new();
    for dep in dependencies
        .iter()
        .filter(|d| d.language == DependencyLanguage::Go)
    {
        dep.validate()?;
        let name = dep.effective_name().to_owned();
        if deps.iter().any(|(existing, _)| *existing == name) {
            continue;
        }
        if dep.version.is_empty() || dep.version == "latest" {
            latest.push(name);
        } else {
            deps.push((name, dep.version.clone()));
        }
    }
    std::fs::write(dir.join("go.mod"), go_mod(module, version, &deps))
        .map_err(|e| e.to_string())?;
    std::fs::write(dir.join("main.go"), main_source(&body)).map_err(|e| e.to_string())?;
    Ok(GoPlan {
        downloads: !deps.is_empty() || !latest.is_empty(),
        latest,
    })
}

/// The legacy helper: whether the module has dependencies to download.
#[cfg(test)]
fn write_module(dir: &Path, module: &str, version: &str, code: &str) -> Result<bool, String> {
    write_module_plan(dir, module, version, code, &[]).map(|plan| plan.downloads)
}

fn go_command(go: Option<&Path>) -> Command {
    let mut cmd = match go {
        Some(go) => Command::new(go),
        None => toolpath::command("go"),
    };
    cmd.kill_on_drop(true);
    cmd
}

/// Adds the missing imports and drops the unused ones; a missing or failing `goimports` changes nothing.
async fn fix_imports(dir: &Path) {
    let mut cmd = toolpath::command("goimports");
    cmd.args(["-w", "main.go"])
        .current_dir(dir)
        .kill_on_drop(true);
    let _ = timeout(IMPORTS_TIMEOUT, cmd.output()).await;
}

/// Builds the module in `scratch` (never `go run`) into `binary`.
async fn build(
    go: Option<&Path>,
    ctx: &LaunchContext,
    scratch: &ScratchDir,
    binary: &Path,
    downloads: bool,
    package_env: &[(String, String)],
) -> Result<(), String> {
    let mut cmd = go_command(go);
    cmd.args(["build", "-o"])
        .arg(binary)
        .arg(".")
        .current_dir(&scratch.0)
        .envs(package_env.iter().map(|(k, v)| (k.as_str(), v.as_str())));
    if downloads {
        // go.sum does not exist yet: let the build record the checksums of the requirements.
        cmd.env("GOFLAGS", "-mod=mod");
    }
    let mut build = spawn_group(cmd, ())?;
    let mut tail = VecDeque::new();
    let mut note = |line: LogLine| {
        if tail.len() == BUILD_TAIL_LINES {
            tail.pop_front();
        }
        tail.push_back(line.text);
    };
    let terminate = build.terminate;
    let code = loop {
        tokio::select! {
            biased;
            () = ctx.cancel.notified() => {
                terminate().await;
                return Err("build cancelled".into());
            }
            Some(line) = build.lines.recv() => note(line),
            code = wait_exit(&mut build.exit) => break code,
        }
    };
    while let Ok(line) = build.lines.try_recv() {
        note(line);
    }
    if code != Some(0) {
        let tail: Vec<String> = tail.into_iter().collect();
        return Err(format!("go build failed:\n{}", tail.join("\n")));
    }
    Ok(())
}

/// Resolves `module@latest` requirements inside the scratch module, using the notebook's isolated Go
/// caches; `go get` rewrites `go.mod` and `go.sum` with the version it picked.
async fn go_get_latest(
    go: Option<&Path>,
    ctx: &LaunchContext,
    dir: &Path,
    modules: &[String],
    package_env: &[(String, String)],
) -> Result<(), String> {
    let mut cmd = go_command(go);
    cmd.arg("get")
        .args(modules.iter().map(|m| format!("{m}@latest")))
        .current_dir(dir)
        .envs(package_env.iter().map(|(k, v)| (k.as_str(), v.as_str())));
    let mut get = spawn_group(cmd, ())?;
    let mut tail = VecDeque::new();
    let mut note = |line: LogLine| {
        if tail.len() == BUILD_TAIL_LINES {
            tail.pop_front();
        }
        tail.push_back(line.text);
    };
    let terminate = get.terminate;
    let code = loop {
        tokio::select! {
            biased;
            () = ctx.cancel.notified() => {
                terminate().await;
                return Err("build cancelled".into());
            }
            Some(line) = get.lines.recv() => note(line),
            code = wait_exit(&mut get.exit) => break code,
        }
    };
    while let Ok(line) = get.lines.try_recv() {
        note(line);
    }
    if code != Some(0) {
        let tail: Vec<String> = tail.into_iter().collect();
        return Err(format!("go get failed:\n{}", tail.join("\n")));
    }
    Ok(())
}

async fn go_version(go: Option<&Path>) -> Result<String, String> {
    let out = go_command(go)
        .arg("version")
        .output()
        .await
        .map_err(|e| format!("could not run go: {e}; install Go first"))?;
    crate::go::parse_go_version(&String::from_utf8_lossy(&out.stdout))
        .ok_or_else(|| "could not read the Go version".into())
}

/// `go` is looked up on the augmented PATH unless a path is given.
async fn launch(
    go: Option<PathBuf>,
    spec: TaskSpec,
    ctx: LaunchContext,
) -> Result<RunningProcess, String> {
    (ctx.report)(BackgroundTaskState::Building);
    let go = go.as_deref();
    let version = go_version(go).await?;
    let scratch = ScratchDir::create().map_err(|e| e.to_string())?;
    // The binary lives outside the scratch folder and is removed when the process has exited.
    let output = ScratchDir::create().map_err(|e| e.to_string())?;
    let binary = output.0.join("cell");
    let module = format!("kbg_{}", uuid::Uuid::new_v4().simple());
    let plan = write_module_plan(
        &scratch.0,
        &module,
        &version,
        &spec.code,
        &spec.dependencies,
    )?;
    fix_imports(&scratch.0).await;
    if !plan.latest.is_empty() {
        go_get_latest(go, &ctx, &scratch.0, &plan.latest, &spec.package_env).await?;
    }
    build(
        go,
        &ctx,
        &scratch,
        &binary,
        plan.downloads,
        &spec.package_env,
    )
    .await?;
    drop(scratch);
    (ctx.report)(BackgroundTaskState::Starting);
    let mut cmd = Command::new(binary);
    cmd.current_dir(&spec.workspace)
        .envs(spec.envs)
        .envs(spec.package_env);
    spawn_group(cmd, output)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::super::{BackgroundTaskActor, BackgroundTaskEvent, Language, TaskKey};
    use super::*;
    use kernbook_core::StreamKind;
    use std::sync::{Arc, Mutex};

    #[test]
    fn dep_directives_become_requirements() {
        let code = "// :dep github.com/google/uuid v1.6.0\nimport \"fmt\"\nfmt.Println(1)";
        let (deps, body) = split_dependencies(code).unwrap();
        assert_eq!(deps, [("github.com/google/uuid".into(), "v1.6.0".into())]);
        assert_eq!(body, "import \"fmt\"\nfmt.Println(1)");
        assert!(split_dependencies("// :dep nope").is_err());
        assert!(split_dependencies("// :dep a b c").is_err());
        assert!(split_dependencies("// :dep x\"y v1.0.0").is_err());
        assert!(split_dependencies("// :dep x/y 1.0.0").is_err());
        assert!(go_mod("kbg_x", "1.22.1", &deps).contains("require github.com/google/uuid v1.6.0"));
    }

    #[test]
    fn main_source_wraps_statements_after_their_imports() {
        assert_eq!(
            main_source("package main\nfunc main() {}"),
            "package main\nfunc main() {}"
        );
        assert!(main_source("func main() {}").starts_with("package main\n\nfunc main()"));
        let wrapped = main_source("import \"fmt\"\nimport (\n\t\"os\"\n)\nfmt.Println(os.Args)");
        let (head, tail) = wrapped.split_once("func main() {\n").unwrap();
        assert!(head.contains("import \"fmt\"") && head.contains("\t\"os\"\n)"));
        assert_eq!(tail, "fmt.Println(os.Args)\n}\n");
    }

    #[test]
    fn stdlib_cells_need_no_downloads_and_no_secret_reaches_the_files() {
        let dir = tempfile::tempdir().unwrap();
        let code = "fmt.Println(os.Getenv(\"KB_SECRET\"))";
        assert!(!write_module(dir.path(), "kbg_x", "1.22.1", code).unwrap());
        let go_mod = std::fs::read_to_string(dir.path().join("go.mod")).unwrap();
        assert!(!go_mod.contains("require") && go_mod.contains("go 1.22.1"));
        let with_dep = "// :dep github.com/google/uuid v1.6.0\nfmt.Println(1)";
        assert!(write_module(dir.path(), "kbg_x", "1.22.1", with_dep).unwrap());
    }

    fn spec(code: &str, workspace: &Path, envs: Vec<(String, String)>) -> TaskSpec {
        TaskSpec {
            language: Language::Go,
            code: code.into(),
            crates: Vec::new(),
            dependencies: Vec::new(),
            workspace: workspace.to_path_buf(),
            envs,
            package_env: Vec::new(),
        }
    }

    fn key() -> TaskKey {
        TaskKey {
            notebook_path: "n.md".into(),
            cell_id: "c".into(),
        }
    }

    /// Starts `code` through the actor and returns it with the events it has emitted so far.
    fn start(
        code: &str,
        workspace: &Path,
        envs: Vec<(String, String)>,
    ) -> (BackgroundTaskActor, Arc<Mutex<Vec<BackgroundTaskEvent>>>) {
        let actor = BackgroundTaskActor::system(Arc::new(crate::clock::SystemClock), true);
        let events = Arc::new(Mutex::new(Vec::new()));
        let store = events.clone();
        actor
            .start(
                key(),
                spec(code, workspace, envs),
                Arc::new(move |e| store.lock().unwrap().push(e)),
            )
            .unwrap();
        (actor, events)
    }

    /// Polls the events until `done` returns something, failing the test on a `Failed` state.
    async fn wait_for<T>(
        events: &Mutex<Vec<BackgroundTaskEvent>>,
        done: impl Fn(&[BackgroundTaskEvent]) -> Option<T>,
    ) -> T {
        timeout(Duration::from_secs(120), async {
            loop {
                let seen = events.lock().unwrap().clone();
                if let Some(value) = done(&seen) {
                    return value;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        })
        .await
        .unwrap()
    }

    fn failure(seen: &[BackgroundTaskEvent]) -> Option<String> {
        seen.iter().find_map(|e| match e {
            BackgroundTaskEvent::StateChanged {
                state: BackgroundTaskState::Failed { message },
            } => Some(message.clone()),
            _ => None,
        })
    }

    fn states(seen: &[BackgroundTaskEvent]) -> Vec<&BackgroundTaskState> {
        seen.iter()
            .filter_map(|e| match e {
                BackgroundTaskEvent::StateChanged { state } => Some(state),
                _ => None,
            })
            .collect()
    }

    fn logged(seen: &[BackgroundTaskEvent], text: &str) -> bool {
        seen.iter().any(|e| {
            matches!(e, BackgroundTaskEvent::LogBatch { lines } if lines.iter().any(|l| l.stream == StreamKind::Stdout && l.text.contains(text)))
        })
    }

    #[tokio::test]
    async fn a_go_cell_builds_runs_with_its_env_and_stops() {
        let workspace = tempfile::tempdir().unwrap();
        let code = "import \"fmt\"\nimport \"os\"\nimport \"time\"\nfmt.Println(\"secret=\" + os.Getenv(\"KB_SECRET\"))\ntime.Sleep(time.Hour)";
        let (actor, events) = start(
            code,
            workspace.path(),
            vec![("KB_SECRET".into(), "s3cret".into())],
        );
        wait_for(&events, |seen| {
            assert_eq!(failure(seen), None, "task failed");
            logged(seen, "secret=s3cret").then_some(())
        })
        .await;
        let seen = events.lock().unwrap().clone();
        let mut order = states(&seen);
        order.dedup();
        assert_eq!(order[0], &BackgroundTaskState::Building);
        assert_eq!(order[1], &BackgroundTaskState::Starting);
        assert!(matches!(order[2], BackgroundTaskState::Running { .. }));
        actor.stop(&key()).await;
        assert!(actor.list().is_empty());
    }

    #[tokio::test]
    async fn a_compile_error_fails_the_task_with_the_compiler_message() {
        let workspace = tempfile::tempdir().unwrap();
        let (_actor, events) = start(
            "func main() { undefinedThing() }",
            workspace.path(),
            Vec::new(),
        );
        let message = wait_for(&events, failure).await;
        assert!(message.starts_with("go build failed:"), "{message}");
        assert!(message.contains("undefinedThing"), "{message}");
    }

    #[tokio::test]
    async fn an_http_server_reports_its_port() {
        let workspace = tempfile::tempdir().unwrap();
        let code = "import (\n\t\"fmt\"\n\t\"net\"\n\t\"net/http\"\n)\nl, _ := net.Listen(\"tcp\", \"127.0.0.1:0\")\nfmt.Println(\"listening on\", l.Addr())\nhttp.Serve(l, nil)";
        let (actor, events) = start(code, workspace.path(), Vec::new());
        let port = wait_for(&events, |seen| {
            assert_eq!(failure(seen), None, "task failed");
            seen.iter().find_map(|e| match e {
                BackgroundTaskEvent::PortDetected { port } => Some(*port),
                _ => None,
            })
        })
        .await;
        assert!(port > 0);
        actor.stop(&key()).await;
    }

    #[tokio::test]
    async fn cancelling_the_build_ends_its_process_group() {
        let dir = tempfile::tempdir().unwrap();
        let pidfile = dir.path().join("pid");
        let go = dir.path().join("go");
        std::fs::write(
            &go,
            format!(
                "#!/bin/sh\nif [ \"$1\" = version ]; then echo go version go1.22.0 test/test; exit 0; fi\nsleep 300 &\necho $! > {}\nwait\n",
                pidfile.display()
            ),
        )
        .unwrap();
        std::fs::set_permissions(&go, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        let cancel = Arc::new(tokio::sync::Notify::new());
        let ctx = LaunchContext {
            report: Arc::new(|_| {}),
            cancel: cancel.clone(),
        };
        let launch = tokio::spawn(launch(
            Some(go),
            spec("fmt.Println(1)", dir.path(), Vec::new()),
            ctx,
        ));
        let sleeper = loop {
            if let Ok(text) = std::fs::read_to_string(&pidfile)
                && let Ok(pid) = text.trim().parse::<i32>()
            {
                break pid;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        };
        cancel.notify_one();
        let result = timeout(Duration::from_secs(10), launch)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(result.err().as_deref(), Some("build cancelled"));
        for _ in 0..100 {
            // SAFETY: signal 0 only checks that the process exists.
            if unsafe { libc::kill(sleeper, 0) } != 0 {
                return;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("the build's child survived the cancellation");
    }
}
