//! Background tasks for TypeScript and JavaScript cells: `deno run` in its own process group.

use super::{BackgroundRunner, BoxFuture, LaunchContext, RunningProcess, TaskSpec};

pub struct DenoRunner;

impl BackgroundRunner for DenoRunner {
    fn launch(
        &self,
        _spec: TaskSpec,
        _ctx: LaunchContext,
    ) -> BoxFuture<Result<RunningProcess, String>> {
        Box::pin(async { Err("Deno background tasks are not available yet".into()) })
    }
}
