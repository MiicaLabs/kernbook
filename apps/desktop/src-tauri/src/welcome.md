# Welcome to kernbook

This notebook is a plain Markdown file on your disk. Read it, run it, change it: kernbook never overwrites `welcome.md` once it exists, so your edits stay.

## A notebook is a Markdown file

Notes are ordinary Markdown. A code cell is a fenced block, and the word after the opening fence picks the language: `python`, `rust` or `sql`. One file can mix all of them, and it stays readable in any editor, in Git and on GitHub. Outputs are not written into the file.

Between two cells, **+ Code**, **+ Notes** and **+ SQL** add a new cell. The menu in a code cell's header switches it between Rust, Python and SQL.

## Notes, SQL, Python and Rust

The four cell types are equal starting points. Pick whichever fits the step you are on, and change language from one cell to the next.

- **Notes** hold the story: headings, lists, links and tables.
- **SQL** queries an embedded database. Relative paths such as `'data.csv'` resolve from the open folder.
- **Python** keeps its variables from one cell to the next.
- **Rust** does the same, and the Inspector's `Add crate (name@ver)` field loads a crate into the notebook. The crate is saved in the file's frontmatter.

Try each one. Every cell below runs on its own.

```sql
SELECT 'Hello from SQL' AS greeting, 6 * 7 AS answer;
```

```python
total = sum(range(1, 11))
print(f"Hello from Python: 1 + … + 10 = {total}")
```

```rust
let squares: Vec<u32> = (1..=5).map(|n| n * n).collect();
println!("Hello from Rust: {squares:?}");
```

## Working in a notebook

- Run the focused cell with **⇧↵** or **⌘↵**. **Run All** in the toolbar runs every code cell in order, and **⌘.** interrupts a running cell.
- A cell's output appears under it and stays when you reopen the notebook, until you run the cell again.
- The Inspector lists the tables and variables your cells created.
- Open **Secrets** (**⌘K**) to store a value such as an API key. Kernels read it as an environment variable, and it never goes into the notebook file.

## Trusted and Restricted

Running code can do anything your account can do, so kernbook asks you to trust a folder before it runs anything there.

- In a **Trusted** folder, cells run and crates build.
- In a **Restricted** folder you can read, edit and save notebooks. Nothing runs until you choose **Trust Workspace** in the banner at the top.

If you opened this file in a Restricted folder, read it first, then trust the folder when you are ready to run the cells above.

## Files and shortcuts

- **⌘S** saves, **⇧⌘S** saves a copy elsewhere. **⌘N** starts a new notebook and **⌘O** opens an existing one.
- New notebooks go to the folder shown in **Settings → Storage** (**⌘,**). You can change it there. This file lives in that folder too.
- **⌘P** opens the command palette, and **⇧⌘L** switches between light and dark.

Edit anything on this page, or delete it and start a new notebook with **⌘N**.
