import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff, Lock, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import type { SecretMeta, SecretScope } from "../ports";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Alert, AlertDescription } from "../primitives/alert";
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

/** Secrets reach kernels as environment variables: same rule as the host. */
const SECRET_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Reveal auto-hides after this long. */
const REVEAL_MS = 15_000;

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
];

function lastUsedLabel(seconds: number | null): string {
  if (seconds === null) return "Never used";
  const diff = seconds - Date.now() / 1000;
  const [unit, size] = RELATIVE_UNITS.find(([, s]) => Math.abs(diff) >= s) ?? ["second", 1];
  const when = new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(Math.round(diff / size), unit);
  return `Used ${when}`;
}

export function SecretsView({
  workspace,
  kernelStale,
  onSecretsChange,
  onRestartKernel,
}: {
  /** The open folder; "" when none. `Workspace` secrets belong to it. */
  workspace: string;
  /** A kernel is running that started before the latest secret change. */
  kernelStale: boolean;
  onSecretsChange: () => void;
  onRestartKernel: () => Promise<unknown>;
}) {
  const transport = useTransport();
  const [scopeFilter, setScopeFilter] = useState<SecretScope>(workspace ? "Workspace" : "Global");
  const [secrets, setSecrets] = useState<SecretMeta[]>([]);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [pendingDelete, setPendingDelete] = useState<SecretMeta | null>(null);
  const [revealing, setRevealing] = useState<string | null>(null);
  const [restarting, setRestarting] = useState(false);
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
  const id = (s: SecretMeta) => `${s.scope}/${s.key}`;

  const hide = (secretId: string) => {
    window.clearTimeout(hideTimers.current.get(secretId));
    hideTimers.current.delete(secretId);
    setRevealed(({ [secretId]: _hidden, ...rest }) => rest);
  };

  const keyError =
    newKey.trim() && !SECRET_NAME.test(newKey.trim())
      ? "Use letters, digits and underscores only, and do not start with a digit (e.g. API_KEY)."
      : null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKey.trim() || !newValue.trim() || keyError) return;
    try {
      await transport.saveSecret(scopeFilter, newKey, newValue);
      setNewKey("");
      setNewValue("");
      setDialogOpen(false);
      toast.success("Secret stored in the macOS Keychain");
      onSecretsChange();
      await reload();
    } catch (err) {
      toast.error(String(err));
    }
  };

  const toggleReveal = async (s: SecretMeta) => {
    if (revealed[id(s)] !== undefined) {
      hide(id(s));
      return;
    }
    setRevealing(id(s));
    try {
      const value = await transport.revealSecret(s.scope, s.key);
      setRevealed((prev) => ({ ...prev, [id(s)]: value }));
      hideTimers.current.set(
        id(s),
        window.setTimeout(() => hide(id(s)), REVEAL_MS),
      );
    } catch (err) {
      toast.error(String(err));
    } finally {
      setRevealing(null);
    }
  };

  const handleRestart = async () => {
    setRestarting(true);
    try {
      await onRestartKernel();
    } finally {
      setRestarting(false);
    }
  };

  const handleDelete = async (s: SecretMeta) => {
    try {
      await transport.deleteSecret(s.scope, s.key);
      hide(id(s));
      onSecretsChange();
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
          <DialogTrigger
            disabled={scopeFilter === "Workspace" && !workspace}
            className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-primary text-on-primary text-xs font-medium hover:opacity-90 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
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
                aria-invalid={keyError !== null}
                aria-describedby={keyError ? "secret-name-error" : undefined}
                className="font-mono text-xs"
              />
              {keyError && (
                <p id="secret-name-error" role="alert" className="text-[12px] text-on-error-container">
                  {keyError}
                </p>
              )}
              <Input
                type="password"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
                placeholder="Secret value (never written to disk)"
                className="font-mono text-xs"
              />
              <DialogFooter className="border-divider">
                <Button type="submit" disabled={keyError !== null} className="rounded-full bg-primary text-on-primary">
                  Save to Keychain
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {kernelStale && (
        <Alert
          role="status"
          className="flex items-center justify-between gap-3 rounded-[14px] border-divider bg-amber-container px-3 py-2"
        >
          <AlertDescription className="text-[13px] text-on-amber-container">
            Secrets changed. The running kernel keeps the old environment until it restarts.
          </AlertDescription>
          <Button
            size="sm"
            disabled={restarting}
            onClick={() => void handleRestart()}
            className="h-7 rounded-full bg-primary text-on-primary hover:opacity-90 text-[11px] gap-1 shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{restarting ? "Restarting…" : "Restart Kernel"}</span>
          </Button>
        </Alert>
      )}

      <div className="rounded-[14px] bg-surface-inset border border-divider p-3 flex items-start gap-3">
        <span className="w-8 h-8 rounded-full bg-emerald-container text-on-emerald-container inline-flex items-center justify-center shrink-0">
          <Lock className="w-4 h-4" />
        </span>
        <p className="text-[13px] text-on-surface-variant leading-relaxed">
          Values are stored in the macOS Keychain. Only the key name and the last 4 characters are indexed locally, and nothing is written to{" "}
          <code className="font-mono text-[11px] text-on-surface">.md</code> files or{" "}
          <code className="font-mono text-[11px] text-on-surface">.ipynb</code> exports. Workspace secrets belong to the open folder. Trusted workspaces pass them, with the Global ones, to kernels as environment variables; Reveal asks for Touch ID or your Mac password.
        </p>
      </div>

      <div className="flex items-center gap-2">
        {(["Workspace", "Global"] as const).map((scope) => (
          <Button
            key={scope}
            variant="ghost"
            disabled={scope === "Workspace" && !workspace}
            title={scope === "Workspace" && !workspace ? "Open a folder to use Workspace secrets" : undefined}
            onClick={() => setScopeFilter(scope)}
            className={`h-auto rounded-full px-3 py-1 text-xs ${
              scopeFilter === scope
                ? "bg-primary-container text-on-primary-container hover:bg-primary-container"
                : "border-divider bg-surface-panel text-on-surface-variant hover:bg-surface-panel hover:text-on-surface"
            }`}
          >
            {scope}
          </Button>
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
              <span
                className="text-[11px] text-on-surface-muted"
                title={row.last_used === null ? undefined : new Date(row.last_used * 1000).toLocaleString()}
              >
                {lastUsedLabel(row.last_used)}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                variant="outline"
                size="sm"
                disabled={revealing === id(row)}
                onClick={() => void toggleReveal(row)}
                className="h-7 rounded-full bg-surface-inset border-divider text-[11px] gap-1"
              >
                {revealed[id(row)] !== undefined ? (
                  <EyeOff className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
                <span>
                  {revealing === id(row)
                    ? "Authenticating…"
                    : revealed[id(row)] !== undefined
                      ? "Hide"
                      : "Reveal (Touch ID)"}
                </span>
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
                onClick={() => setPendingDelete(row)}
                className="h-7 rounded-full text-[11px] text-on-surface-muted hover:text-on-error-container"
              >
                Delete
              </Button>
            </div>
          </div>
        ))}
      </section>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={`Delete ${pendingDelete?.key ?? "secret"}?`}
        description={`This removes the ${pendingDelete?.scope.toLowerCase()} secret from the macOS Keychain. It cannot be undone.`}
        confirmLabel="Delete secret"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) void handleDelete(pendingDelete);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
