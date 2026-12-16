import { GitBranch } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import type { GitHubAuthState } from "../../ports";
import { DeviceFlowPanel } from "../git/DeviceFlowPanel";
import { Segmented, useSettings, type SettingsSection } from "./kit";

/** The GitHub auth state, read again after a sign-in or sign-out. */
function useGithubAuth() {
  const transport = useTransport();
  const [auth, setAuth] = useState<GitHubAuthState | null>(null);
  const refresh = useCallback(() => {
    transport.githubAuthStatus().then(setAuth, () => setAuth(null));
  }, [transport]);
  useEffect(refresh, [refresh]);
  return { auth, refresh };
}

function GithubAccount() {
  const { t } = useI18n();
  const { auth, refresh } = useGithubAuth();
  const status =
    auth?.source === "github_oauth" && auth.connected
      ? t("settings.github.oauth", { user: auth.username ?? "" })
      : auth?.gh_available
        ? t("settings.github.ghCli")
        : t("settings.github.none");
  return (
    <div className="flex flex-col gap-2">
      <p data-testid="github-status" className="text-[13px] text-on-surface">{status}</p>
      <DeviceFlowPanel auth={auth} onAuthChange={refresh} />
    </div>
  );
}

function Identity() {
  const { t } = useI18n();
  const { auth } = useGithubAuth();
  const unset = t("settings.identity.unset");
  const missing = auth !== null && (!auth.git_user_name || !auth.git_user_email);
  return (
    <div className="flex flex-col gap-2">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
        <dt className="font-mono text-[12px] text-on-surface-variant">{t("settings.identity.name")}</dt>
        <dd data-testid="git-user-name" className="text-on-surface">{auth?.git_user_name || unset}</dd>
        <dt className="font-mono text-[12px] text-on-surface-variant">{t("settings.identity.email")}</dt>
        <dd data-testid="git-user-email" className="text-on-surface">{auth?.git_user_email || unset}</dd>
      </dl>
      {missing && <p data-testid="git-identity-help" className="font-mono text-[11px] text-on-surface-muted">{t("settings.identity.help")}</p>}
    </div>
  );
}

function PullStrategy() {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  return (
    <Segmented
      label={t("settings.pull.title")}
      testId="pull-strategy"
      value={prefs.gitPullStrategy}
      onChange={(gitPullStrategy) => onUpdate({ gitPullStrategy })}
      options={[
        { value: "ff_only", label: t("settings.pull.ffOnly"), testId: "pull-strategy-ff_only" },
        { value: "rebase", label: t("settings.pull.rebase"), testId: "pull-strategy-rebase" },
      ]}
    />
  );
}

export const gitSection: SettingsSection = {
  id: "git",
  label: "settings.section.git",
  icon: GitBranch,
  items: [
    { id: "github", title: "settings.github.title", description: "settings.github.desc", rawKeywords: ["GitHub", "OAuth", "SSH", "gh"], keywords: ["settings.github.connect", "settings.github.disconnect"], control: <GithubAccount /> },
    { id: "identity", title: "settings.identity.title", description: "settings.identity.desc", rawKeywords: ["user.name", "user.email"], control: <Identity /> },
    { id: "pull", title: "settings.pull.title", description: "settings.pull.desc", layout: "row", keywords: ["settings.pull.ffOnly", "settings.pull.rebase"], control: <PullStrategy /> },
  ],
};
