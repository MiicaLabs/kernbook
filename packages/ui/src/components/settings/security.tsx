import { Folder, FolderOpen, KeyRound, ShieldAlert, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import type { TrustedWorkspaceEntry } from "../../ports";
import { Badge, Button } from "../../kit";
import { Switch } from "../../primitives/switch";
import { isLinux } from "../../lib/platform";
import { cn } from "../../lib/utils";
import { InsetRow, useSettings, type SettingsSection } from "./kit";

function ActiveWorkspace() {
  const { t } = useI18n();
  const { workspacePath, trusted } = useSettings();
  return (
    <InsetRow
      icon={<FolderOpen />}
      action={
        workspacePath && (
          <Badge variant="soft" tone={trusted ? "success" : "warning"} size="lg" className="shrink-0 font-medium">
            {trusted ? <ShieldCheck aria-hidden className="size-3" /> : <ShieldAlert aria-hidden className="size-3" />}
            {trusted ? t("settings.trust.trusted") : t("settings.trust.restricted")}
          </Badge>
        )
      }
    >
      <code data-testid="active-workspace" className="block truncate type-label text-on-surface" title={workspacePath ?? undefined}>
        {workspacePath ?? t("settings.trust.noWorkspace")}
      </code>
    </InsetRow>
  );
}

/** Where secrets live on this OS: shown so the row is not a bare paragraph. */
function SecretStore() {
  const { t } = useI18n();
  return (
    <span className="flex items-center gap-1.5 rounded-full border border-divider bg-surface-inset px-3 py-1 type-label font-medium text-on-surface-variant">
      <KeyRound aria-hidden className="size-3.5" />
      {isLinux() ? t("settings.keychain.linux") : t("settings.keychain.mac")}
    </span>
  );
}

function TrustToggle() {
  const { t } = useI18n();
  const { trusted, onToggleTrust } = useSettings();
  return <Switch aria-label={t("settings.trust.title")} data-testid="trust-toggle" checked={trusted} onCheckedChange={(checked) => onToggleTrust(checked)} />;
}

function TrustedFolders() {
  const { t } = useI18n();
  const transport = useTransport();
  const [entries, setEntries] = useState<TrustedWorkspaceEntry[] | null>(null);
  const refresh = useCallback(() => {
    transport.listTrustedWorkspaces().then(setEntries, () => setEntries([]));
  }, [transport]);
  useEffect(refresh, [refresh]);

  const revoke = async (path: string) => {
    try {
      await transport.revokeTrustedWorkspace(path);
    } catch (err) {
      toast.error(String(err));
    }
    refresh();
  };

  if (entries === null) return null;
  if (entries.length === 0) return <p className="type-body text-on-surface-muted">{t("settings.trusted.empty")}</p>;
  return (
    <ul data-testid="trusted-list" className="flex flex-col gap-2">
      {entries.map((entry) => (
        <li key={entry.path}>
          <InsetRow
            icon={<Folder />}
            action={
              <Button
                variant="surface"
                data-testid="trusted-revoke"
                aria-label={t("settings.trusted.revokeLabel", { path: entry.path })}
                onClick={() => void revoke(entry.path)}
                size="pill" className="w-fit shrink-0"
              >
                {t("settings.trusted.revoke")}
              </Button>
            }
          >
            <code className="block truncate type-label text-on-surface" title={entry.path}>{entry.path}</code>
          </InsetRow>
        </li>
      ))}
    </ul>
  );
}

export const securitySection: SettingsSection = {
  id: "security",
  label: "settings.section.security",
  icon: ShieldCheck,
  items: [
    { id: "active-workspace", title: "settings.trust.workspace", layout: "stack", control: <ActiveWorkspace /> },
    {
      id: "trust",
      title: "settings.trust.title",
      description: "settings.trust.desc",
      layout: "row",
      rawKeywords: ["Rust", "Python", "SQL", "Deno", "TypeScript", "JavaScript", "Go", "Cargo"],
      control: <TrustToggle />,
    },
    { id: "trusted-folders", title: "settings.trusted.title", description: "settings.trusted.desc", keywords: ["settings.trusted.revoke"], control: <TrustedFolders /> },
    { id: "keychain", title: "settings.keychain.title", description: "settings.keychain.desc", layout: "row", rawKeywords: ["Keychain", "Secret Service", "keyring"], control: <SecretStore /> },
  ],
};
