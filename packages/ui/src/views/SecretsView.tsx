import { useState } from "react";
import { useI18n } from "../i18n";
import type { SecretMeta } from "../ports";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { NewSecretDialog } from "../components/secrets/NewSecretDialog";
import { ScopeTabs } from "../components/secrets/ScopeTabs";
import { SecretRow } from "../components/secrets/SecretRow";
import { secretId } from "../components/secrets/secrets";
import { SecretsInfo } from "../components/secrets/SecretsInfo";
import { StaleKernelAlert } from "../components/secrets/StaleKernelAlert";
import { useSecrets } from "../components/secrets/use-secrets";

export function SecretsView({
  workspace,
  kernelStale,
  kernelRestarting,
  onSecretsChange,
  onRestartKernel,
}: {
  /** The open folder; "" when none. `Workspace` secrets belong to it. */
  workspace: string;
  /** A kernel is running that started before the latest secret change. */
  kernelStale: boolean;
  /** The stale kernel is being restarted from the alert. */
  kernelRestarting: boolean;
  onSecretsChange: () => void;
  onRestartKernel: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const { scopeFilter, setScopeFilter, visible, revealed, revealing, create, toggleReveal, remove } = useSecrets(
    workspace,
    onSecretsChange,
  );
  const [pendingDelete, setPendingDelete] = useState<SecretMeta | null>(null);

  return (
    <div className="mx-auto flex flex-col gap-4" style={{ maxWidth: 920 }}>
      <div className="flex items-center justify-between gap-3">
        <h1 className="type-heading text-on-surface">{t("secrets.title")}</h1>
        <NewSecretDialog scope={scopeFilter} disabled={scopeFilter === "Workspace" && !workspace} onCreate={create} />
      </div>

      {kernelStale && <StaleKernelAlert restarting={kernelRestarting} onRestartKernel={onRestartKernel} />}

      <SecretsInfo />

      <ScopeTabs scope={scopeFilter} workspace={workspace} onChange={setScopeFilter} />

      <section className="rounded-card bg-surface-card border border-divider cell-elevation divide-y divide-divider overflow-hidden">
        {visible.length === 0 && (
          <p className="px-4 py-3 type-body text-on-surface-muted">{scopeFilter === "Workspace" ? t("secrets.noneWorkspace") : t("secrets.noneGlobal")}</p>
        )}
        {visible.map((row) => (
          <SecretRow
            key={secretId(row)}
            secret={row}
            value={revealed[secretId(row)]}
            revealing={revealing === secretId(row)}
            onToggleReveal={() => void toggleReveal(row)}
            onDelete={() => setPendingDelete(row)}
          />
        ))}
      </section>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={t("secrets.deleteTitle", { key: pendingDelete?.key ?? t("secrets.deleteFallback") })}
        description={t("secrets.deleteBody", { scope: pendingDelete?.scope.toLowerCase() ?? "" })}
        confirmLabel={t("secrets.deleteConfirm")}
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete) void remove(pendingDelete);
          setPendingDelete(null);
        }}
      />
    </div>
  );
}
