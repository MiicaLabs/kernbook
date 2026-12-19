import { FolderOpen, FolderPlus, Github } from "lucide-react";
import { useI18n } from "../../i18n";
import type { ThemeModeSetting, ThemePreset, UserPreferences } from "../../ports";
import { Button } from "../../primitives/button";
import { Switch } from "../../primitives/switch";
import { Segmented } from "../settings/kit";
import { ChoiceCard, PathChip } from "./cards";

export type WorkspaceChoice = "starter" | "open";

const MODES: ThemeModeSetting[] = ["auto", "light", "dark"];
const PRESETS: ThemePreset[] = ["miica-obsidian", "quiet-studio", "warm-paper", "high-contrast"];

/** Step 4: where notebooks live (a new folder or one already in use) and how the app looks. */
export function WorkspaceSetup({
  choice,
  onChoice,
  trust,
  onTrust,
  defaultFolder,
  onChangeFolder,
  openedFolder,
  prefs,
  onUpdatePrefs,
}: {
  choice: WorkspaceChoice;
  /** Choosing "open" asks for the folder right away. */
  onChoice: (choice: WorkspaceChoice) => void;
  trust: boolean;
  onTrust: (trust: boolean) => void;
  defaultFolder: string;
  onChangeFolder: () => void;
  openedFolder: string | null;
  prefs: UserPreferences;
  onUpdatePrefs: (patch: Partial<UserPreferences>) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="m-auto flex w-full max-w-[520px] flex-col gap-5">
      <section aria-label={t("onboarding.workspace")} className="flex flex-col gap-2">
        <h2 className="px-1 text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">{t("onboarding.workspace")}</h2>
        <div role="radiogroup" aria-label={t("onboarding.workspace")} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <ChoiceCard
            selected={choice === "starter"}
            onSelect={() => onChoice("starter")}
            icon={<FolderPlus className="size-[18px]" />}
            title={t("onboarding.createStarter")}
            description={t("onboarding.createStarterDesc")}
          >
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <PathChip path={defaultFolder || "~/Documents/Kernbook"} />
              </div>
              <Button size="sm" variant="outline" onClick={onChangeFolder} className="h-7 shrink-0 rounded-full px-3 text-xs">
                {t("onboarding.change")}
              </Button>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium text-on-surface">
              <Switch size="sm" checked={trust} onCheckedChange={onTrust} aria-label={t("onboarding.trustNew")} />
              {t("onboarding.trustNew")}
            </label>
          </ChoiceCard>
          <ChoiceCard
            selected={choice === "open"}
            onSelect={() => onChoice("open")}
            icon={<FolderOpen className="size-[18px]" />}
            title={t("onboarding.openExisting")}
            description={t("onboarding.openExistingDesc")}
          >
            <PathChip path={openedFolder ?? t("onboarding.chooseFolder")} muted={!openedFolder} />
            <div className="flex flex-col items-start gap-1.5">
              <span className="inline-flex h-[22px] items-center gap-1.5 whitespace-nowrap rounded-full bg-amber-container px-2.5 text-xs font-medium text-on-amber-container">
                <span className="size-1.5 rounded-full bg-amber" />
                {t("onboarding.restrictedMode")}
              </span>
              <p className="text-[11px] text-on-surface-muted">{t("onboarding.locked")}</p>
            </div>
          </ChoiceCard>
        </div>
      </section>

      <section aria-label={t("onboarding.appearance")} className="flex flex-col gap-2">
        <h2 className="px-1 text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">{t("onboarding.appearance")}</h2>
        <div className="flex flex-col gap-2 rounded-2xl border border-divider bg-surface-card p-3">
          <Segmented
            label={t("settings.theme.title")}
            value={prefs.themeMode}
            options={MODES.map((mode) => ({ value: mode, label: t(`settings.theme.${mode}`) }))}
            onChange={(themeMode) => onUpdatePrefs({ themeMode })}
          />
          <Segmented
            label={t("settings.preset.title")}
            value={prefs.themePreset}
            options={PRESETS.map((preset) => ({ value: preset, label: t(`settings.preset.${preset}`) }))}
            onChange={(themePreset) => onUpdatePrefs({ themePreset })}
          />
        </div>
      </section>

      <p className="flex items-center gap-2 px-1 text-xs text-on-surface-muted">
        <Github aria-hidden className="size-3.5" />
        {t("onboarding.github")}
      </p>
    </div>
  );
}
