# Welcome to kernbook

This notebook is a plain Markdown file on your disk. Read it, run it, change it: kernbook never overwrites `welcome.md` once it exists, so your edits stay.

Each section below covers one part of kernbook and ends with something you can run. Go top to bottom the first time, because later cells build on earlier ones. **Run All** in the toolbar does exactly that.

## 1. What a notebook is

A notebook is a Markdown file. Text is ordinary Markdown, and a code cell is a fenced block whose first word names the language: `python`, `rust` or `sql`. One file can mix all of them. It stays readable in any editor, in Git and on GitHub, and outputs are not written into it.

Hover a cell and **+ Code** or **+ Notes** appears under it to add a new cell. The language pill in a code cell's header switches it between Rust, Python, SQL, TypeScript, JavaScript and Go.

## 2. Running a cell

Click a code cell and press **⇧↵** or **⌘↵**. The result appears under the cell and is kept when you reopen the notebook, until you run the cell again. **⌘.** interrupts a cell that is still running.

Try it on this one:

```sql
SELECT 'Hello from kernbook' AS greeting;
```

## 3. Notes

Notes are Markdown cells: headings, lists, links, tables and code in backticks. Double-click a note to edit it, and press **Esc** or **⇧↵** to see the result. Use them for the reasoning around your code, as this page does.

## 4. SQL, step by step

SQL runs in a database that lives in memory and starts on your first SQL cell. A query needs a table to read from, so the cells below build one first. Run them in order.

**Step 1. Create a table.** `CREATE OR REPLACE` makes this cell safe to run again: it starts the table over.

```sql
CREATE OR REPLACE TABLE sales (
  sold_on DATE,
  item VARCHAR,
  quantity INTEGER,
  unit_price DECIMAL(6, 2)
);
```

The result is empty because creating a table returns no rows. The table now exists.

**Step 2. Add rows.** Run this once: running it again adds the same rows a second time, so run step 1 first if you want a clean table.

```sql
INSERT INTO sales VALUES
  ('2026-01-05', 'notebook', 3, 4.50),
  ('2026-01-05', 'pen', 10, 1.20),
  ('2026-01-06', 'notebook', 2, 4.50),
  ('2026-01-07', 'stapler', 1, 12.00),
  ('2026-01-07', 'pen', 6, 1.20);
```

The result is a single row with the number of rows added.

**Step 3. Query it.** The result is a table you can scroll.

```sql
SELECT item, sum(quantity) AS sold, sum(quantity * unit_price) AS revenue
FROM sales
GROUP BY item
ORDER BY revenue DESC;
```

**Step 4. Look at what exists.** The Inspector panel on the right lists every table with its column and row counts, here `sales`. The toolbar button at the top right shows or hides it.

A few facts about SQL cells:

- A cell can hold several statements separated by `;`. It shows the result of the last one that returns rows.
- Tables stay for the whole session. They disappear when you quit kernbook or press **Reset** next to the SQL engine in **Runtimes**.
- A table shows its first 500 rows and tells you the total.
- To query a file, put it in the open folder and write `SELECT * FROM 'data.csv'`. Relative paths start from that folder.

## 5. Python, step by step

Python keeps its variables between cells, so one cell can define data and the next can use it.

**Step 1. Define some data.**

```python
temperatures = [18.5, 21.0, 19.5, 23.0, 22.5]
print(f"{len(temperatures)} readings")
```

**Step 2. Use it in another cell.** If this cell reports that `temperatures` is not defined, run step 1 first.

```python
from statistics import mean

average = mean(temperatures)
print(f"Average: {average:.1f}")
```

The Inspector now lists `temperatures` and `average` with their types and values. The last expression of a cell is shown too, so a cell that ends with `average` prints it without `print`.

Python needs a Python 3 install with a Jupyter kernel. If it reads **Not detected**, **Doctor** in the sidebar says what is missing.

## 6. Rust, step by step

Rust cells share their `let` bindings in the same way. The first Rust cell takes a moment while kernbook starts the engine.

**Step 1. Define some data.**

```rust
let temperatures = vec![18.5, 21.0, 19.5, 23.0, 22.5];
println!("{} readings", temperatures.len());
```

**Step 2. Use it in another cell.**

```rust
let average = temperatures.iter().sum::<f64>() / temperatures.len() as f64;
println!("Average: {average:.1}");
```

**Step 3. Add a crate.** To use a library, type `serde_json@1` in the Inspector's **Add crate** field. kernbook loads it into the running session and saves it in the notebook's frontmatter, so it loads again when you reopen the file. Removing a crate asks for a restart, because a running Rust session cannot unload it.

## 7. Languages side by side

Notes, SQL, Python, Rust, TypeScript, JavaScript and Go are equal: use whichever fits the step you are on. TypeScript and JavaScript run on Deno, and Go runs on gonb; **Runtimes** sets them up. Each language keeps its own state, so a Python variable is not visible from SQL or Rust. To pass data between them, write it to a file in the open folder and read it back.

**Runtimes** in the sidebar shows each engine and lets you stop or restart it. A restart clears that language's variables, and you run its cells again from the top.

## 8. Trusted and Restricted folders

Running code can do anything your account can do, so kernbook asks you to trust a folder before it runs anything there.

- In a **Trusted** folder, cells run and crates build.
- In a **Restricted** folder you can read, edit and save notebooks. No cell runs until you choose **Trust Workspace** in the banner at the top. **Inspect Files** lets you read the folder first.

If you opened this file in a Restricted folder, read it first, then trust the folder when you want to run the cells above.

## 9. Saving and files

- **⌘S** saves the notebook and **⇧⌘S** saves a copy elsewhere. **⌘N** starts a new notebook and **⌘O** opens an existing one.
- New notebooks go to the folder shown in **Settings → Storage** (**⌘,**), where you can change it. This file lives in that folder too.
- A notebook is one `.md` file, so you can rename it, move it and keep it in Git like any other file.

## 10. Secrets

Press **⌘K** to store a value such as an API key. Python and Rust read it as an environment variable, and it never goes into the notebook file. A running engine keeps its old environment until you restart it.

## 11. Shortcuts

- **⇧↵** or **⌘↵** runs the cell, and **⌘.** interrupts it.
- **⌘P** opens the command palette.
- **⌘S** saves, **⇧⌘S** saves a copy, **⌘N** creates a notebook and **⌘O** opens one.
- **⌘K** opens Secrets and **⌘,** opens Settings.
- **⇧⌘L** switches between light and dark.

Edit anything on this page, or delete it and start your own notebook with **⌘N**.
