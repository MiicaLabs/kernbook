import { Check, Copy, ExternalLink, Info, PlayCircle, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import { currentPlatform } from "../../lib/platform";
import type { UpdateCheckResult } from "../../ports";
import { Button } from "../../kit";
import { Switch } from "../../primitives/switch";
import { cn } from "../../lib/utils";
import { BrandMonogram } from "../BrandMonogram";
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
  return (
    <span className="flex items-center gap-2.5">
      <BrandMonogram size={22} />
      <code data-testid="app-version" className="rounded-full border border-divider bg-surface-inset px-3 py-1 type-label text-on-surface">
        {useVersion() ?? t("settings.version.unknown")}
      </code>
    </span>
  );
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
      <Button variant="surface" data-testid="check-updates" disabled={checking} onClick={() => void check()} size="pill" className="w-fit shrink-0">
        <RefreshCw aria-hidden className={cn("size-3.5", checking && "animate-spin")} />
        {checking ? t("settings.updates.checking") : t("settings.updates.check")}
      </Button>
      {message && <p role="status" data-testid="update-result" className="type-body text-on-surface-variant">{message}</p>}
      {result?.status === "update_available" && (
        <p data-testid="update-hint" className="type-label text-on-surface-muted">
          {currentPlatform() === "mac" ? t("settings.updates.hintMac") : t("settings.updates.hintLinux")}
        </p>
      )}
    </div>
  );
}

/**
 * What a bug report needs: version, OS and locale. The webview reports an Intel Mac and "MacIntel" even on
 * Apple silicon, so the architecture is left to the Doctor's redacted report, which reads it from the host.
 */
function diagnostics(version: string | null): string {
  const os = currentPlatform() === "linux" ? "Linux" : "macOS";
  return [`Kernbook ${version ?? "unknown"}`, `OS: ${os}`, `Locale: ${navigator.language}`].join("\n");
}

function System() {
  const { t } = useI18n();
  const version = useVersion();
  const [copied, setCopied] = useState(false);
  const info = diagnostics(version);
  return (
    <div className="flex flex-col gap-2">
      <pre data-testid="diagnostic-info" className="rounded-xl border border-divider bg-surface-inset px-3.5 py-3 font-mono type-label leading-relaxed text-on-surface">{info}</pre>
      <Button
        variant="surface"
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
        size="pill" className="w-fit shrink-0"
      >
        {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
        {copied ? t("common.copied") : t("settings.system.copy")}
      </Button>
    </div>
  );
}

function ReplayTour() {
  const { t } = useI18n();
  const { onReplayOnboarding } = useSettings();
  if (!onReplayOnboarding) return null;
  return (
    <Button variant="surface" data-testid="replay-onboarding" onClick={onReplayOnboarding} size="pill" className="w-fit shrink-0">
      <PlayCircle aria-hidden className="size-3.5 text-on-surface-muted" />
      {t("settings.replay.button")}
    </Button>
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
          variant="surface"
          data-testid={`link-${link.id}`}
          onClick={() => void transport.openExternalUrl(link.url)}
          size="pill" className="w-fit shrink-0"
        >
          {t(link.label)}
          <ExternalLink aria-hidden className="size-3.5 text-on-surface-muted" />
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
    { id: "system", title: "settings.system.title", description: "settings.system.desc", rawKeywords: ["diagnostic", "OS"], keywords: ["settings.system.copy"], control: <System /> },
    { id: "replay", title: "settings.replay.title", description: "settings.replay.desc", keywords: ["settings.replay.button"], layout: "row", control: <ReplayTour /> },
    { id: "links", title: "settings.links.title", keywords: ["settings.links.github", "settings.links.releaseNotes", "settings.links.license"], control: <Links /> },
  ],
};
