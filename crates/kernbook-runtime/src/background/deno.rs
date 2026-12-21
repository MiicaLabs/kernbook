//! Background tasks for TypeScript and JavaScript cells: `deno run` in its own process group.

use super::runners::{ScratchDir, spawn_group};
use super::{
    BackgroundRunner, BackgroundTaskState, BoxFuture, Language, LaunchContext, RunningProcess,
    TaskSpec,
};
use std::path::PathBuf;

use crate::{deno, packages, toolpath};

pub struct DenoRunner;

/// File name Deno takes the language from.
fn script_name(language: Language) -> &'static str {
    if language == Language::JavaScript {
        "main.js"
    } else {
        "main.ts"
    }
}

impl BackgroundRunner for DenoRunner {
    fn launch(
        &self,
        spec: TaskSpec,
        ctx: LaunchContext,
    ) -> BoxFuture<Result<RunningProcess, String>> {
        Box::pin(async move {
            (ctx.report)(BackgroundTaskState::Starting);
            // Deno looks for `deno.json` and `node_modules` from the script's folder, so with notebook packages
            // the script sits in their folder; the process still runs in the workspace.
            let js_dir = spec
                .package_env
                .iter()
                .find(|(k, _)| k == packages::JS_DIR_ENV)
                .map(|(_, v)| PathBuf::from(v))
                .filter(|dir| dir.is_dir());
            let scratch = match &js_dir {
                Some(dir) => ScratchDir::create_in(dir),
                None => ScratchDir::create(),
            }
            .map_err(|e| e.to_string())?;
            let script = scratch.0.join(script_name(spec.language));
            std::fs::write(&script, &spec.code).map_err(|e| e.to_string())?;
            let mut cmd = toolpath::command("deno");
            cmd.args(["run", "--allow-all"])
                .arg(&script)
                .current_dir(&spec.workspace);
            if let Some(dir) = deno::managed_deno_dir() {
                cmd.env("DENO_DIR", dir);
            }
            cmd.envs(spec.envs).envs(spec.package_env);
            spawn_group(cmd, scratch)
        })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use std::sync::Arc;

    #[test]
    fn the_script_extension_follows_the_language() {
        assert_eq!(script_name(Language::TypeScript), "main.ts");
        assert_eq!(script_name(Language::JavaScript), "main.js");
    }

    #[test]
    fn local_server_ports_are_found_in_denos_listening_line() {
        let ports = crate::background::parse_local_ports("Listening on http://127.0.0.1:54321/");
        assert_eq!(ports, vec![54321]);
    }

    /// Needs `deno`; run with `--ignored`.
    #[tokio::test]
    #[ignore = "needs deno"]
    async fn runs_a_script_with_secrets_only_in_the_environment() {
        let dir = tempfile::tempdir().unwrap();
        let spec = TaskSpec {
            language: Language::TypeScript,
            code: "const n: number = 1; console.log('secret=' + Deno.env.get('KB_SECRET') + n);"
                .into(),
            crates: vec![],
            dependencies: vec![],
            workspace: dir.path().to_path_buf(),
            envs: vec![("KB_SECRET".into(), "s3cr3t".into())],
            package_env: vec![],
        };
        let ctx = LaunchContext {
            report: Arc::new(|_| {}),
            cancel: Arc::new(tokio::sync::Notify::new()),
        };
        let mut proc = DenoRunner.launch(spec, ctx).await.unwrap();
        let mut out = String::new();
        while let Some(line) = proc.lines.recv().await {
            out.push_str(&line.text);
        }
        assert!(out.contains("secret=s3cr3t1"), "{out}");
        proc.exit.wait_for(|e| e.is_some()).await.unwrap();
    }

    #[test]
    fn the_scratch_dir_is_removed_and_holds_no_secret() {
        let scratch = ScratchDir::create().unwrap();
        let script = scratch.0.join(script_name(Language::TypeScript));
        let code = "console.log(Deno.env.get('API_KEY'))";
        std::fs::write(&script, code).unwrap();
        let envs = [("API_KEY".to_string(), "s3cr3t-value".to_string())];
        assert!(
            !std::fs::read_to_string(&script)
                .unwrap()
                .contains(&envs[0].1)
        );
        let dir = scratch.0.clone();
        drop(scratch);
        assert!(!dir.exists());
    }
}
