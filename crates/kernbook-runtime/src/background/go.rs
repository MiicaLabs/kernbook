//! Background tasks for Go cells: `go build`, then the binary, each in its own process group.

use super::{BackgroundRunner, BoxFuture, LaunchContext, RunningProcess, TaskSpec};

pub struct GoRunner;

impl BackgroundRunner for GoRunner {
    fn builds(&self) -> bool {
        true
    }

    fn launch(
        &self,
        _spec: TaskSpec,
        _ctx: LaunchContext,
    ) -> BoxFuture<Result<RunningProcess, String>> {
        Box::pin(async { Err("Go background tasks are not available yet".into()) })
    }
}
