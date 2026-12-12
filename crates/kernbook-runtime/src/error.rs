#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Kernel(String),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error(transparent)]
    Zmq(#[from] zeromq::ZmqError),
}

pub type Result<T> = std::result::Result<T, Error>;
