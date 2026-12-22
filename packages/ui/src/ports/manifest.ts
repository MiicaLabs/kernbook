export type ManifestLanguage = "sql" | "python" | "rust" | "ts" | "js" | "go";

/** `<workspace>/.kernbook`: declarative only, never a secret, never a command. */
export interface WorkspaceManifest {
  schema_version: 1;
  workspace: {
    name: string | null;
    description: string | null;
    default_language: ManifestLanguage | null;
    ignore_paths: string[];
  };
  runtimes: { enabled: ManifestLanguage[] };
  sync: { default_branch: string | null; auto_fetch: boolean };
}

export interface ManifestDiagnostic {
  level: "error" | "warning";
  /** Dotted field such as `workspace.ignore_paths`; null for the whole file. */
  field: string | null;
  message: string;
}

export interface ManifestReadResult {
  /** Null when the file has errors. */
  manifest: WorkspaceManifest | null;
  diagnostics: ManifestDiagnostic[];
}

export interface ManifestWriteResult {
  /** Nothing is written while false. */
  ok: boolean;
  diagnostics: ManifestDiagnostic[];
}
