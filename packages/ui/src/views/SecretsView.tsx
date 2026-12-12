import { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff, Lock } from "lucide-react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import type { SecretMeta, SecretScope } from "../ports";
import { Button } from "../primitives/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../primitives/dialog";
import { Input } from "../primitives/input";

export function SecretsView() {
  const transport = useTransport();
  const [scopeFilter, setScopeFilter] = useState<SecretScope>("Workspace");
  const [secrets, setSecrets] = useState<SecretMeta[]>([]);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");

  const reload = useCallback(
    () => transport.listSecrets().then(setSecrets, (err) => toast.error(String(err))),
    [transport],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  const visible = secrets.filter((s) => s.scope === scopeFilter);
  const id = (s: SecretMeta) => `${s.scope}/${s.key}`;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKey.trim() || !newValue.trim()) return;
    try {
      await transport.saveSecret(scopeFilter, newKey, newValue);
      setNewKey("");
      setNewValue("");
      setDialogOpen(false);
      toast.success("Secret stored in the macOS Keychain");
      await reload();
    } catch (err) {
      toast.error(String(err));
    }
  };

  const toggleReveal = async (s: SecretMeta) => {
    if (revealed[id(s)] !== undefined) {
      setRevealed(({ [id(s)]: _hidden, ...rest }) => rest);
      return;
    }
    try {
      const value = await transport.revealSecret(s.scope, s.key);
      setRevealed((prev) => ({ ...prev, [id(s)]: value }));
    } catch (err) {
      toast.error(String(err));
    }
  };

  const handleDelete = async (s: SecretMeta) => {
    try {
      await transport.deleteSecret(s.scope, s.key);
      setRevealed(({ [id(s)]: _gone, ...rest }) => rest);
      await reload();
    } catch (err) {
      toast.error(String(err));
    }
  };

  return (
    <div className="mx-auto flex flex-col gap-4" style={{ maxWidth: 920 }}>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[24px] leading-8 font-semibold tracking-[-0.4px] text-on-surface">
          Secrets
        </h1>

        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-primary text-on-primary text-xs font-medium hover:opacity-90 cursor-pointer">
            + New Secret
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="pr-8">Store Secret in macOS Keychain ({scopeFilter})</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleCreate} className="flex flex-col gap-3 mt-2">
              <Input
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                placeholder="ENV_VAR_NAME"
                className="font-mono text-xs"
              />
              <Input
                type="password"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder="Secret value (never written to disk)"
                className="font-mono text-xs"
              />
              <DialogFooter className="border-divider">
                <Button type="submit" className="rounded-full bg-primary text-on-primary">
                  Save to Keychain
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="rounded-[14px] bg-surface-inset border border-divider p-3 flex items-start gap-3">
        <span className="w-8 h-8 rounded-full bg-emerald-container text-on-emerald-container inline-flex items-center justify-center shrink-0">
          <Lock className="w-4 h-4" />
        </span>
        <p className="text-[13px] text-on-surface-variant leading-relaxed">
          Values are stored in the macOS Keychain. Only the key name and the last 4 characters are indexed locally, and nothing is written to{" "}
          <code className="font-mono text-[11px] text-on-surface">.md</code> files or{" "}
          <code className="font-mono text-[11px] text-on-surface">.ipynb</code> exports.
        </p>
      </div>

      <div className="flex items-center gap-2">
        {(["Workspace", "Global"] as const).map((scope) => (
          <button
            key={scope}
            type="button"
            onClick={() => setScopeFilter(scope)}
            className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
              scopeFilter === scope
                ? "bg-primary-container text-on-primary-container"
                : "bg-surface-panel border border-divider text-on-surface-variant hover:text-on-surface"
            }`}
          >
            {scope}
          </button>
        ))}
      </div>

      <section className="rounded-[14px] bg-surface-card border border-divider cell-elevation divide-y divide-divider overflow-hidden">
        {visible.length === 0 && (
          <p className="px-4 py-3 text-[13px] text-on-surface-muted">No {scopeFilter.toLowerCase()} secrets yet.</p>
        )}
        {visible.map((row) => (
          <div
            key={id(row)}
            className="px-4 py-3 flex items-center justify-between gap-3 flex-wrap"
          >
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <span className="font-mono text-xs font-medium text-on-surface">
                {row.key}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-surface-inset border border-divider font-mono text-[11px] text-on-surface-variant break-all">
                {revealed[id(row)] ?? row.masked_hint}
              </span>
              <span className="text-[11px] text-on-surface-muted">{row.last_used}</span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => void toggleReveal(row)}
                className="h-7 rounded-full bg-surface-inset border-divider text-[11px] gap-1"
              >
                {revealed[id(row)] !== undefined ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
                <span>{revealed[id(row)] !== undefined ? "Hide" : "Reveal (Keychain)"}</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void navigator.clipboard.writeText(`std::env::var("${row.key}")?`);
                  toast.success("Copied Rust env reference");
                }}
                className="h-7 rounded-full bg-surface-inset border-divider text-[11px]"
              >
                Copy Reference
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleDelete(row)}
                className="h-7 rounded-full text-[11px] text-on-surface-muted hover:text-on-error-container"
              >
                Delete
              </Button>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
