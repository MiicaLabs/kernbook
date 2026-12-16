import { Check, Copy, Download, X } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n";
import type { Platform } from "../../lib/platform";
import type { UpdateCheckResult } from "../../ports";
import { Button } from "../../primitives/button";

export const BREW_UPGRADE_COMMAND = "brew upgrade --cask kernbook";

/**
 * Tells the user a newer release exists and how to install it on their OS. Nothing is downloaded by the app.
 * The banner stays hidden for a version the user dismissed; a newer one shows it again.
 */
export function UpdateBanner({
  update,
  platform,
  dismissedVersion,
  onDismiss,
  onOpenUrl,
}: {
  update: UpdateCheckResult;
  platform: Platform;
  dismissedVersion: string | null;
  /** Called with the version being dismissed, so the host can remember it. */
  onDismiss: (version: string) => void;
  /** Opens a link in the system browser (the host's `openExternalUrl`). */
  onOpenUrl: (url: string) => void;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const latest = update.latest_version;
  if (update.status !== "update_available" || !latest || latest === dismissedVersion) return null;

  const copy = async () => {
    await navigator.clipboard.writeText(BREW_UPGRADE_COMMAND);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div
      role="region"
      aria-label={t("update.title", { latest })}
      data-testid="update-available-banner"
      className="flex shrink-0 items-start justify-between gap-3 border-b border-divider bg-primary-container px-4 py-2 text-on-primary-container"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex items-center gap-2 text-[13px] font-medium">
          <Download aria-hidden className="size-4 shrink-0" />
          {t("update.title", { latest })}
        </p>
        <p className="text-[12px]" data-testid="update-versions">
          {t("update.versions", { current: update.current_version, latest })}
        </p>
        {platform === "mac" ? (
          <>
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <span>{t("update.brewHint")}</span>
              <code data-testid="update-brew-command" className="rounded-md bg-surface-card px-2 py-0.5 font-mono text-[12px] text-on-surface">
                {BREW_UPGRADE_COMMAND}
              </code>
              <Button variant="outline" size="xs" data-testid="update-copy" onClick={() => void copy()} className="h-6 gap-1 rounded-full border-divider bg-surface-card text-[11px] text-on-surface">
                {copied ? <Check className="size-3 text-emerald" /> : <Copy className="size-3" />}
                {copied ? t("common.copied") : t("update.copyBrew")}
              </Button>
            </div>
            <p className="text-[11px]" data-testid="update-quarantine">{t("update.quarantine")}</p>
          </>
        ) : (
          <p className="text-[12px]" data-testid="update-linux-hint">{t("update.linuxHint")}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {update.release_url && (
          <Button
            variant="outline"
            size="sm"
            data-testid="update-release-link"
            onClick={() => onOpenUrl(update.release_url as string)}
            className="h-7 rounded-full border-divider bg-surface-card text-[11px] text-on-surface"
          >
            {platform === "mac" ? t("update.releaseNotes") : t("update.openRelease")}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          data-testid="update-dismiss"
          aria-label={t("update.dismiss")}
          onClick={() => onDismiss(latest)}
          className="text-on-primary-container hover:bg-surface-hover"
        >
          <X aria-hidden className="size-3.5" />
        </Button>
      </div>
    </div>
  );
}
