import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import type { SecretMeta, SecretScope } from "../../ports";
import { REVEAL_MS, secretId } from "./secrets";

/** The stored secrets of a scope, and the requests that store, reveal and delete them. */
export function useSecrets(workspace: string, onSecretsChange: () => void) {
  const { t } = useI18n();
  const transport = useTransport();
  const [scopeFilter, setScopeFilter] = useState<SecretScope>(workspace ? "Workspace" : "Global");
  const [secrets, setSecrets] = useState<SecretMeta[]>([]);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [revealing, setRevealing] = useState<string | null>(null);
  const hideTimers = useRef(new Map<string, number>());

  // Revealed values live only in this component: leaving the view drops them.
  useEffect(() => {
    const timers = hideTimers.current;
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);

  const reload = useCallback(
    () => transport.listSecrets().then(setSecrets, (err) => toast.error(String(err))),
    [transport],
  );

  // Another folder has its own `Workspace` secrets: drop what is shown, and revealed values with it.
  useEffect(() => {
    hideTimers.current.forEach((t) => window.clearTimeout(t));
    hideTimers.current.clear();
    setRevealed({});
    if (!workspace) setScopeFilter("Global");
    void reload();
  }, [reload, workspace]);

  const visible = secrets.filter((s) => s.scope === scopeFilter);

  const hide = (id: string) => {
    window.clearTimeout(hideTimers.current.get(id));
    hideTimers.current.delete(id);
    setRevealed(({ [id]: _hidden, ...rest }) => rest);
  };

  /** Stores a secret in the current scope; `onStored` runs once it is saved, before the list is read again. */
  const create = async (key: string, value: string, onStored: () => void) => {
    try {
      await transport.saveSecret(scopeFilter, key, value);
      onStored();
      toast.success(t("secrets.stored"));
      onSecretsChange();
      await reload();
    } catch (err) {
      toast.error(String(err));
    }
  };

  const toggleReveal = async (s: SecretMeta) => {
    const id = secretId(s);
    if (revealed[id] !== undefined) {
      hide(id);
      return;
    }
    setRevealing(id);
    try {
      const value = await transport.revealSecret(s.scope, s.key);
      setRevealed((prev) => ({ ...prev, [id]: value }));
      hideTimers.current.set(
        id,
        window.setTimeout(() => hide(id), REVEAL_MS),
      );
    } catch (err) {
      toast.error(String(err));
    } finally {
      setRevealing(null);
    }
  };

  const remove = async (s: SecretMeta) => {
    try {
      await transport.deleteSecret(s.scope, s.key);
      hide(secretId(s));
      onSecretsChange();
      await reload();
    } catch (err) {
      toast.error(String(err));
    }
  };

  return { scopeFilter, setScopeFilter, visible, revealed, revealing, create, toggleReveal, remove };
}
