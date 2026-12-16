//! The declarative `.kernbook` workspace manifest, and the Settings helpers for trust and caches.

mod caches;
mod format;
mod io;
pub mod types;

pub use caches::{runtime_caches, trusted_entry};
pub use format::{parse_manifest, serialize_manifest, validate_manifest};
pub use io::{read_manifest, write_manifest};
