//! The workspace folder as the sidebar sees it: a sorted tree of notebooks, create, rename, move and delete
//! confined to the workspace root, and a watcher that reports outside changes but not the app's own writes.

mod fs_ops;
mod watcher;

pub use fs_ops::{create_entry, delete_entry, list_tree, move_entry, rename_entry};
pub use watcher::{EchoGuard, WorkspaceTreeWatcher, shared_echo_guard};

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum FileKind {
    Md,
    Ipynb,
}

/// One node of the sidebar tree. Paths are absolute.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum TreeNode {
    Dir {
        name: String,
        path: String,
        children: Vec<TreeNode>,
    },
    File {
        name: String,
        path: String,
        file_kind: FileKind,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntryKind {
    Folder,
    Notebook,
}

/// Dotfiles (`.git`, `.venv`, `.DS_Store`, editor swap files) and build output never show up in the tree
/// and never count as a change.
pub(crate) fn is_noise(name: &str) -> bool {
    name.starts_with('.') || matches!(name, "target" | "node_modules")
}
