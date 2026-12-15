//! Output batching and local port detection for background tasks.

use super::{FLUSH_BYTES, LogLine};

/// Collects lines until a batch is worth sending: the actor flushes it every tick or when it reaches 64 KB.
#[derive(Default)]
pub struct LogBatcher {
    pending: Vec<LogLine>,
    bytes: usize,
}

impl LogBatcher {
    /// Adds a line; the batch to send now when the size limit is reached.
    pub fn push(&mut self, line: LogLine) -> Option<Vec<LogLine>> {
        self.bytes += line.text.len();
        self.pending.push(line);
        if self.bytes >= FLUSH_BYTES {
            self.take()
        } else {
            None
        }
    }

    pub fn take(&mut self) -> Option<Vec<LogLine>> {
        self.bytes = 0;
        (!self.pending.is_empty()).then(|| std::mem::take(&mut self.pending))
    }
}

const LOCAL_HOSTS: [&str; 4] = ["127.0.0.1:", "localhost:", "0.0.0.0:", "[::1]:"];

/// Ports of local bind addresses in `line`. Other hosts are ignored, as is a host name that is only the
/// tail of a longer one (`mylocalhost:80`, `a.localhost:80`, `10.127.0.0.1:80`).
pub fn parse_local_ports(line: &str) -> Vec<u16> {
    let mut ports = Vec::new();
    for host in LOCAL_HOSTS {
        for (at, _) in line.match_indices(host) {
            let glued = line[..at]
                .chars()
                .next_back()
                .is_some_and(|c| c.is_ascii_alphanumeric() || "._-".contains(c));
            let digits: String = line[at + host.len()..]
                .chars()
                .take_while(char::is_ascii_digit)
                .collect();
            if let Ok(port) = digits.parse::<u16>()
                && port != 0
                && !glued
                && !ports.contains(&port)
            {
                ports.push(port);
            }
        }
    }
    ports
}
