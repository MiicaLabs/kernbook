export type SecretScope = "Workspace" | "Global";

export interface SecretMeta {
  key: string;
  scope: SecretScope;
  masked_hint: string;
  /** Unix seconds of the last kernel start that received this secret; null until then. */
  last_used: number | null;
}
