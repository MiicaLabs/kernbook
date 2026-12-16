import { Info } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import { currentPlatform } from "../../lib/platform";
import type { UpdateCheckResult } from "../../ports";
import { Button } from "../../primitives/button";
import { Switch } from "../../primitives/switch";
import { useSettings, type SettingsSection } from "./kit";

const REPO = "https://github.com/MiicaLabs/kernbook";
const LINKS = [
  { id: "github", label: "settings.links.github", url: REPO },
  { id: "release-notes", label: "settings.links.releaseNotes", url: `${REPO}/releases` },
  { id: "license", label: "settings.links.license", url: `${REPO}/blob/main/LICENSE-MIT` },
] as const;

function useVersion() {
  const transport = useTransport();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    transport.getAppVersion().then(setVersion, () => setVersion(null));
  }, [transport]);
  return version;
}

function Version() {
  const { t } = useI18n();
  return <code data-testid="app-version" className="text-[12px] text-on-surface">{useVersion() ?? t("settings.version.unknown")}</code>;
}

function UpdateToggle() {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  return (
    <Switch
      aria-label={t("settings.updates.title")}
      data-testid="toggle-update-check"
      checked={prefs.checkForUpdatesOnStartup}
      onCheckedChange={(checkForUpdatesOnStartup) => onUpdate({ checkForUpdatesOnStartup })}
    />
  );
}

function CheckNow() {
  const { t } = useI18n();
  const transport = useTransport();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);

  const check = async () => {
    setChecking(true);
    try {
      setResult(await transport.checkForUpdates());
    } catch {
      setResult({ status: "unavailable", current_version: "", latest_version: null, release_url: null, published_at: null });
    } finally {
      setChecking(false);
    }
  };

  const message =
    result?.status === "up_to_date"
      ? t("settings.updates.upToDate", { version: result.current_version })
      : result?.status === "update_available"
        ? t("settings.updates.available", { latest: result.latest_version ?? "", current: result.current_version })
        : result
          ? t("settings.updates.unavailable")
          : null;

  return (
    <div className="flex flex-col gap-2">
      <Button variant="outline" data-testid="check-updates" disabled={checking} onClick={() => void check()} className="h-8 w-fit rounded-full border-divider bg-surface-inset px-3 text-xs">
        {checking ? t("settings.updates.checking") : t("settings.updates.check")}
      </Button>
      {message && <p role="status" data-testid="update-result" className="text-[12px] text-on-surface-variant">{message}</p>}
      {result?.status === "update_available" && (
        <p data-testid="update-hint" className="text-[12px] text-on-surface-muted">
          {currentPlatform() === "mac" ? t("settings.updates.hintMac") : t("settings.updates.hintLinux")}
        </p>
      )}
    </div>
  );
}

/** What a bug report needs: version, OS and the webview's platform string. */
function diagnostics(version: string | null): string {
  const os = currentPlatform() === "linux" ? "Linux" : "macOS";
  const arch = /arm64|aarch64/i.test(navigator.userAgent) ? "arm64" : /x86_64|x64|intel/i.test(`${navigator.userAgent} ${navigator.platform}`) ? "x86_64" : "unknown";
  return [`Kernbook ${version ?? "unknown"}`, `OS: ${os}`, `Arch: ${arch}`, `Platform: ${navigator.platform}`, `Locale: ${navigator.language}`].join("\n");
}

function System() {
  const { t } = useI18n();
  const version = useVersion();
  const [copied, setCopied] = useState(false);
  const info = diagnostics(version);
  return (
    <div className="flex flex-col gap-2">
      <pre data-testid="diagnostic-info" className="rounded-lg border border-divider bg-surface-inset px-3 py-2 font-mono text-[12px] text-on-surface">{info}</pre>
      <Button
        variant="outline"
        data-testid="copy-diagnostic"
        onClick={() =>
          navigator.clipboard.writeText(info).then(
            () => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            },
            (err) => toast.error(String(err)),
          )
        }
        className="h-8 w-fit rounded-full border-divider bg-surface-inset px-3 text-xs"
      >
        {copied ? t("common.copied") : t("settings.system.copy")}
      </Button>
    </div>
  );
}

function Links() {
  const { t } = useI18n();
  const transport = useTransport();
  return (
    <div className="flex flex-wrap gap-2">
      {LINKS.map((link) => (
        <Button
          key={link.id}
          variant="outline"
          data-testid={`link-${link.id}`}
          onClick={() => void transport.openExternalUrl(link.url)}
          className="h-8 rounded-full border-divider bg-surface-inset px-3 text-xs"
        >
          {t(link.label)}
        </Button>
      ))}
    </div>
  );
}

export const aboutSection: SettingsSection = {
  id: "about",
  label: "settings.section.about",
  icon: Info,
  items: [
    { id: "version", title: "settings.version", layout: "row", control: <Version /> },
    { id: "update-toggle", title: "settings.updates.title", description: "settings.updates.desc", layout: "row", control: <UpdateToggle /> },
    { id: "check-now", title: "settings.updates.check", keywords: ["settings.updates.hintMac", "settings.updates.hintLinux"], rawKeywords: ["brew", ".deb", "AppImage"], control: <CheckNow /> },
    { id: "system", title: "settings.system.title", description: "settings.system.desc", rawKeywords: ["diagnostic", "OS", "arch"], keywords: ["settings.system.copy"], control: <System /> },
    { id: "links", title: "settings.links.title", keywords: ["settings.links.github", "settings.links.releaseNotes", "settings.links.license"], control: <Links /> },
  ],
};
