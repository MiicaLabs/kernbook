use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::Result;

/// Jupyter kernel connection file, as written for `evcxr_jupyter` and `ipykernel`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectionInfo {
    pub ip: String,
    pub transport: String,
    pub signature_scheme: String,
    pub key: String,
    pub shell_port: u16,
    pub iopub_port: u16,
    pub stdin_port: u16,
    pub control_port: u16,
    pub hb_port: u16,
}

impl ConnectionInfo {
    /// A loopback connection on five free ports, signed with `key`.
    pub fn local(key: String) -> Result<Self> {
        // The listeners stay open until all five ports are picked so they are distinct.
        let listeners = (0..5)
            .map(|_| std::net::TcpListener::bind("127.0.0.1:0"))
            .collect::<std::io::Result<Vec<_>>>()?;
        let ports = listeners
            .iter()
            .map(|l| l.local_addr().map(|a| a.port()))
            .collect::<std::io::Result<Vec<_>>>()?;
        Ok(Self {
            ip: "127.0.0.1".into(),
            transport: "tcp".into(),
            signature_scheme: "hmac-sha256".into(),
            key,
            shell_port: ports[0],
            iopub_port: ports[1],
            stdin_port: ports[2],
            control_port: ports[3],
            hb_port: ports[4],
        })
    }

    pub fn read(path: &Path) -> Result<Self> {
        Ok(serde_json::from_slice(&std::fs::read(path)?)?)
    }
}
