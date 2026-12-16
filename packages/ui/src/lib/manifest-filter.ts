/** Normalizes a manifest `ignore_paths` entry: no leading `./`, no trailing slash. */
const clean = (entry: string) => entry.replace(/^\.\//, "").replace(/\/+$/, "");

/** Whether `path` (absolute, inside `root`) is one of the `ignorePaths` of the manifest or lies under one. */
export function isIgnored(root: string, path: string, ignorePaths: readonly string[]): boolean {
  const prefix = root.endsWith("/") ? root : `${root}/`;
  if (!path.startsWith(prefix)) return false;
  const relative = path.slice(prefix.length);
  return ignorePaths.some((entry) => {
    const e = clean(entry);
    return e !== "" && (relative === e || relative.startsWith(`${e}/`));
  });
}
