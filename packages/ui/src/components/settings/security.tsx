import { ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import type { TrustedWorkspaceEntry } from "../../ports";
import { Button } from "../../primitives/button";
import { Switch } from "../../primitives/switch";
import { useSettings, type SettingsSection } from "./kit";

function ActiveWorkspace() {
  const { t } = useI18n();
  const { workspacePath } = useSettings();
  return (
    <code data-testid="active-workspace" className="block truncate text-[12px] text-on-surface" title={workspacePath ?? undefined}>
      {workspacePath ?? t("settings.trust.noWorkspace")}
    </code>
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
  if (entries.length === 0) return <p className="text-[12px] text-on-surface-muted">{t("settings.trusted.empty")}</p>;
  return (
    <ul data-testid="trusted-list" className="flex flex-col gap-1.5">
      {entries.map((entry) => (
        <li key={entry.path} className="flex items-center justify-between gap-3 rounded-lg border border-divider bg-surface-inset px-3 py-1.5">
          <code className="truncate text-[12px] text-on-surface" title={entry.path}>{entry.path}</code>
          <Button
            variant="outline"
            size="sm"
            data-testid="trusted-revoke"
            aria-label={t("settings.trusted.revokeLabel", { path: entry.path })}
            onClick={() => void revoke(entry.path)}
            className="h-7 shrink-0 rounded-full border-divider text-xs"
          >
            {t("settings.trusted.revoke")}
          </Button>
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
    { id: "keychain", title: "settings.keychain.title", description: "settings.keychain.desc", rawKeywords: ["Keychain", "Secret Service", "keyring"], control: null },
  ],
};
