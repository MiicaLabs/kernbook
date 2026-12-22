import type { SecretMeta, SecretScope } from "../secrets";

/** Secrets (values live in the OS keychain, never in the notebook or the database). */
export interface SecretsTransport {
  listSecrets(): Promise<SecretMeta[]>;
  saveSecret(scope: SecretScope, key: string, value: string): Promise<SecretMeta>;
  revealSecret(scope: SecretScope, key: string): Promise<string>;
  deleteSecret(scope: SecretScope, key: string): Promise<void>;
}
