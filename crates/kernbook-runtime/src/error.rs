#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Kernel(String),
    /// No kernelspec of this name on the machine.
    #[error("the '{0}' kernel is not installed")]
    NotInstalled(String),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Zmq(#[from] zeromq::ZmqError),
}

pub type Result<T> = std::result::Result<T, Error>;
