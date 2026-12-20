import type { ManifestLanguage, WorkspaceManifest } from "../ports";

export const MANIFEST_LANGUAGES: ManifestLanguage[] = ["rust", "python", "sql", "ts", "js", "go"];

/** A manifest with nothing set: every runtime enabled, no name, no ignored path. */
export const emptyManifest = (): WorkspaceManifest => ({
  schema_version: 1,
  workspace: { name: null, description: null, default_language: null, ignore_paths: [] },
  runtimes: { enabled: [...MANIFEST_LANGUAGES] },
  sync: { default_branch: null, auto_fetch: false },
});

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
