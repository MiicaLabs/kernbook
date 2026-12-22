import type { SecretMeta, SecretsTransport } from "../../ports";
import { mockSecrets } from "./state";

export const mockSecretsTransport: SecretsTransport = {
  listSecrets: async () => [...mockSecrets.values()].map((s) => s.meta),
  saveSecret: async (scope, key, value) => {
    const meta: SecretMeta = {
      key: key.trim().toUpperCase(),
      scope,
      masked_hint: `••••••••••••${value.slice(-4)}`,
      last_used: null,
    };
    mockSecrets.set(`${scope}/${meta.key}`, { meta, value });
    return meta;
  },
  revealSecret: async (scope, key) => mockSecrets.get(`${scope}/${key}`)?.value ?? "",
  deleteSecret: async (scope, key) => void mockSecrets.delete(`${scope}/${key}`),
};
