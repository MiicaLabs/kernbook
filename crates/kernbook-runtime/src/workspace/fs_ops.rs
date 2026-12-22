use super::{EchoGuard, EntryKind, FileKind, TreeNode, is_noise};
use crate::{Error, Result};
use kernbook_core::markdown::serialize_markdown_notebook;
use kernbook_core::{Cell, NotebookDocument};
use std::fs;
use std::path::{Path, PathBuf};

fn refuse<T>(msg: &str) -> Result<T> {
    Err(Error::Kernel(msg.to_string()))
}

fn canonical_root(root: &Path) -> Result<PathBuf> {
    Ok(fs::canonicalize(root)?)
}

/// The entry at `path` with its parent resolved (symlinks and `..` gone) and required to sit inside `root`.
/// The entry itself is not followed, so a symlink can be renamed or deleted without touching its target.
/// The root has no parent inside itself, so it is refused here.
fn confine(root: &Path, path: &Path) -> Result<PathBuf> {
    if !path.is_absolute() {
        return refuse("the path must be absolute");
    }
    let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
        return refuse("invalid path");
    };
    let parent = fs::canonicalize(parent)?;
    if !parent.starts_with(root) {
        return refuse("the path is outside the workspace");
    }
    // Hidden and noise folders (`.git`, `.venv`, `target`...) are never listed, so they are never edited either.
    let hidden = parent
        .strip_prefix(root)
        .into_iter()
        .flat_map(Path::components)
        .chain(std::iter::once(std::path::Component::Normal(name)))
        .any(|c| super::is_noise(&c.as_os_str().to_string_lossy()));
    if hidden {
        return refuse("hidden and build folders cannot be changed from the app");
    }
    Ok(parent.join(name))
}

/// An existing folder inside `root` (the root included).
fn confine_dir(root: &Path, dir: &Path) -> Result<PathBuf> {
    if !dir.is_absolute() {
        return refuse("the path must be absolute");
    }
    let dir = fs::canonicalize(dir)?;
    if !dir.starts_with(root) {
        return refuse("the path is outside the workspace");
    }
    if !dir.is_dir() {
        return refuse("the destination is not a folder");
    }
    Ok(dir)
}

fn check_name(name: &str) -> Result<&str> {
    let name = name.trim();
    if name.is_empty() || name.starts_with('.') || name.contains(['/', '\\', '\0']) {
        return refuse("invalid name");
    }
    Ok(name)
}

fn ensure_free(path: &Path) -> Result<()> {
    if path.symlink_metadata().is_ok() {
        return refuse("an entry with this name already exists");
    }
    Ok(())
}

fn file_kind(name: &str) -> Option<FileKind> {
    match Path::new(name).extension()?.to_str()? {
        "md" => Some(FileKind::Md),
        "ipynb" => Some(FileKind::Ipynb),
        _ => None,
    }
}

/// Folders first, then notebooks, each sorted case-insensitively. Symlinks are not followed, so the tree
/// cannot leave the root or loop.
pub fn list_tree(root: &Path) -> Result<Vec<TreeNode>> {
    read_level(&canonical_root(root)?)
}

fn read_level(dir: &Path) -> Result<Vec<TreeNode>> {
    let mut nodes = Vec::new();
    for entry in fs::read_dir(dir)?.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if is_noise(&name) {
            continue;
        }
        let path = entry.path();
        if kind.is_dir() {
            // An unreadable subfolder shows as empty rather than failing the whole tree.
            let children = read_level(&path).unwrap_or_default();
            nodes.push(TreeNode::Dir {
                path: path.to_string_lossy().into_owned(),
                name,
                children,
            });
        } else if kind.is_file()
            && let Some(file_kind) = file_kind(&name)
        {
            nodes.push(TreeNode::File {
                path: path.to_string_lossy().into_owned(),
                name,
                file_kind,
            });
        }
    }
    let sort_key = |n: &TreeNode| match n {
        TreeNode::Dir { name, .. } => (0, name.to_lowercase()),
        TreeNode::File { name, .. } => (1, name.to_lowercase()),
    };
    nodes.sort_by_key(sort_key);
    Ok(nodes)
}

/// Creates a folder, or a notebook (`.md` appended when missing) holding a title with a short note and an empty code cell, inside `parent`.
pub fn create_entry(
    root: &Path,
    parent: &Path,
    name: &str,
    kind: EntryKind,
    guard: &EchoGuard,
    locale: &str,
) -> Result<PathBuf> {
    let root = canonical_root(root)?;
    let parent = confine_dir(&root, parent)?;
    let mut name = check_name(name)?.to_string();
    if kind == EntryKind::Notebook && !name.ends_with(".md") {
        name.push_str(".md");
    }
    let target = parent.join(&name);
    ensure_free(&target)?;
    guard.record(&target);
    match kind {
        EntryKind::Folder => fs::create_dir(&target)?,
        EntryKind::Notebook => {
            let title = name.trim_end_matches(".md");
            let note = if locale == "fr" {
                "Écrivez vos notes en Markdown ici, puis exécutez le code dans la cellule ci-dessous."
            } else {
                "Write notes in Markdown here, and run code in the cell below."
            };
            let doc = NotebookDocument {
                path: target.to_string_lossy().into_owned(),
                default_kernel: "rust".into(),
                crates: Vec::new(),
                dependencies: Vec::new(),
                cells: vec![
                    Cell::Markdown {
                        id: uuid::Uuid::new_v4().to_string(),
                        source: format!("# {title}\n\n{note}"),
                    },
                    Cell::Code {
                        id: uuid::Uuid::new_v4().to_string(),
                        language: "rust".into(),
                        source: String::new(),
                        execution_count: None,
                        pin: None,
                        readonly: false,
                    },
                ],
            };
            let mut file = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&target)?;
            std::io::Write::write_all(&mut file, serialize_markdown_notebook(&doc).as_bytes())?;
        }
    }
    Ok(target)
}

/// Renames in place. A file keeps its extension when the new name has none.
pub fn rename_entry(
    root: &Path,
    path: &Path,
    new_name: &str,
    guard: &EchoGuard,
) -> Result<PathBuf> {
    let root = canonical_root(root)?;
    let source = confine(&root, path)?;
    let meta = fs::symlink_metadata(&source)?;
    let mut name = check_name(new_name)?.to_string();
    if meta.is_file()
        && let Some(ext) = source.extension().and_then(|e| e.to_str())
        && Path::new(&name).extension().is_none()
    {
        name = format!("{name}.{ext}");
    }
    let target = source.with_file_name(name);
    ensure_free(&target)?;
    guard.record(&source);
    guard.record(&target);
    fs::rename(&source, &target)?;
    Ok(target)
}

/// Moves into the folder `new_parent`; a folder cannot move into itself.
pub fn move_entry(
    root: &Path,
    path: &Path,
    new_parent: &Path,
    guard: &EchoGuard,
) -> Result<PathBuf> {
    let root = canonical_root(root)?;
    let source = confine(&root, path)?;
    let parent = confine_dir(&root, new_parent)?;
    let Some(name) = source.file_name() else {
        return refuse("invalid path");
    };
    if parent.starts_with(&source) {
        return refuse("a folder cannot move into itself");
    }
    let target = parent.join(name);
    ensure_free(&target)?;
    guard.record(&source);
    guard.record(&target);
    fs::rename(&source, &target)?;
    Ok(target)
}

/// Deletes a file or a folder with its content; the workspace root is refused.
pub fn delete_entry(root: &Path, path: &Path, guard: &EchoGuard) -> Result<()> {
    let root = canonical_root(root)?;
    let source = confine(&root, path)?;
    if source == root {
        return refuse("the workspace root cannot be deleted");
    }
    let meta = fs::symlink_metadata(&source)?;
    guard.record(&source);
    if meta.is_dir() {
        fs::remove_dir_all(&source)?;
    } else {
        fs::remove_file(&source)?;
    }
    Ok(())
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, PathBuf, EchoGuard) {
        let dir = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        (dir, root, EchoGuard::default())
    }

    #[test]
    fn tree_is_sorted_and_skips_noise_and_other_files() {
        let (_d, root, _g) = setup();
        for dir in [".git", ".venv", "node_modules", "target", "Zeta", "alpha"] {
            fs::create_dir(root.join(dir)).unwrap();
        }
        for file in [
            "b.md",
            "A.md",
            "n.ipynb",
            "notes.txt",
            ".DS_Store",
            "alpha/in.md",
            "target/x.md",
        ] {
            fs::write(root.join(file), "x").unwrap();
        }
        let names: Vec<String> = list_tree(&root)
            .unwrap()
            .iter()
            .map(|n| match n {
                TreeNode::Dir { name, .. } | TreeNode::File { name, .. } => name.clone(),
            })
            .collect();
        assert_eq!(names, ["alpha", "Zeta", "A.md", "b.md", "n.ipynb"]);
        let json = serde_json::to_value(list_tree(&root).unwrap()).unwrap();
        assert_eq!(json[0]["kind"], "dir");
        assert_eq!(json[0]["children"][0]["file_kind"], "md");
    }

    #[test]
    fn create_notebook_appends_md_and_parses_back() {
        let (_d, root, g) = setup();
        let path = create_entry(&root, &root, "idea", EntryKind::Notebook, &g, "en").unwrap();
        assert_eq!(path, root.join("idea.md"));
        let doc = kernbook_core::markdown::parse_markdown_notebook(
            "idea.md",
            &fs::read_to_string(&path).unwrap(),
        );
        assert_eq!(doc.cells.len(), 2);
        let again = create_entry(&root, &root, "idea.md", EntryKind::Notebook, &g, "en");
        assert!(again.is_err(), "never overwrites");
        let folder = create_entry(&root, &root, "sub", EntryKind::Folder, &g, "en").unwrap();
        assert!(folder.is_dir());
    }

    #[test]
    fn a_new_notebook_note_follows_the_interface_language() {
        let (_d, root, g) = setup();
        let english = create_entry(&root, &root, "idea", EntryKind::Notebook, &g, "en").unwrap();
        let text = fs::read_to_string(&english).unwrap();
        assert!(text.contains("Write notes in Markdown here, and run code in the cell below."));

        let french = create_entry(&root, &root, "idee", EntryKind::Notebook, &g, "fr").unwrap();
        let text = fs::read_to_string(&french).unwrap();
        assert!(text.contains("# idee"));
        assert!(text.contains("Écrivez vos notes en Markdown ici"));
        let doc = kernbook_core::markdown::parse_markdown_notebook("idee.md", &text);
        assert_eq!(doc.cells.len(), 2);
        assert!(matches!(
            &doc.cells[1],
            Cell::Code { language, source, .. } if language == "rust" && source.is_empty()
        ));
    }

    #[test]
    fn rename_and_move_keep_extension_and_refuse_overwrite() {
        let (_d, root, g) = setup();
        fs::create_dir(root.join("sub")).unwrap();
        fs::write(root.join("a.md"), "a").unwrap();
        fs::write(root.join("b.md"), "b").unwrap();
        let renamed = rename_entry(&root, &root.join("a.md"), "c", &g).unwrap();
        assert_eq!(renamed, root.join("c.md"));
        assert!(rename_entry(&root, &renamed, "b.md", &g).is_err());
        let moved = move_entry(&root, &renamed, &root.join("sub"), &g).unwrap();
        assert_eq!(moved, root.join("sub/c.md"));
        assert!(move_entry(&root, &root.join("sub"), &root.join("sub"), &g).is_err());
        assert!(rename_entry(&root, &moved, "x/y", &g).is_err());
        assert!(rename_entry(&root, &moved, "..", &g).is_err());
        assert!(rename_entry(&root, &moved, "   ", &g).is_err());
        assert_eq!(
            rename_entry(&root, &moved, "d.md", &g).unwrap(),
            root.join("sub/d.md")
        );
    }

    #[test]
    fn paths_outside_the_root_are_refused() {
        let (_d, root, g) = setup();
        let outside = tempfile::tempdir().unwrap();
        let out = fs::canonicalize(outside.path()).unwrap();
        fs::write(out.join("secret.md"), "s").unwrap();
        fs::create_dir(root.join("sub")).unwrap();
        let dotdot = root.join("sub/../../secret.md");

        assert!(delete_entry(&root, &out.join("secret.md"), &g).is_err());
        assert!(delete_entry(&root, &dotdot, &g).is_err());
        assert!(rename_entry(&root, &out.join("secret.md"), "z", &g).is_err());
        assert!(move_entry(&root, &out.join("secret.md"), &root, &g).is_err());
        fs::write(root.join("a.md"), "a").unwrap();
        assert!(move_entry(&root, &root.join("a.md"), &out, &g).is_err());
        assert!(create_entry(&root, &out, "n", EntryKind::Notebook, &g, "en").is_err());
        assert!(delete_entry(&root, Path::new("relative.md"), &g).is_err());
        assert!(out.join("secret.md").exists());
    }

    #[cfg(unix)]
    #[test]
    fn escaping_symlinks_are_refused_and_not_followed() {
        let (_d, root, g) = setup();
        let outside = tempfile::tempdir().unwrap();
        let out = fs::canonicalize(outside.path()).unwrap();
        fs::write(out.join("secret.md"), "s").unwrap();
        std::os::unix::fs::symlink(&out, root.join("link")).unwrap();

        assert!(delete_entry(&root, &root.join("link/secret.md"), &g).is_err());
        assert!(
            create_entry(
                &root,
                &root.join("link"),
                "n",
                EntryKind::Notebook,
                &g,
                "en"
            )
            .is_err()
        );
        assert!(
            list_tree(&root).unwrap().is_empty(),
            "symlinked dir is not listed"
        );
        // Deleting the link removes the link only.
        delete_entry(&root, &root.join("link"), &g).unwrap();
        assert!(out.join("secret.md").exists());
    }

    #[test]
    fn the_root_cannot_be_deleted() {
        let (_d, root, g) = setup();
        assert!(delete_entry(&root, &root, &g).is_err());
        assert!(delete_entry(&root, &root.join("."), &g).is_err());
        assert!(root.exists());
        fs::create_dir(root.join("sub")).unwrap();
        fs::write(root.join("sub/a.md"), "a").unwrap();
        delete_entry(&root, &root.join("sub"), &g).unwrap();
        assert!(!root.join("sub").exists());
    }
}
