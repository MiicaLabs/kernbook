import { FolderOpen, FolderPlus, Github } from "lucide-react";
import { useI18n } from "../../i18n";
import type { ThemeModeSetting, ThemePreset, UserPreferences } from "../../ports";
import { Button } from "../../primitives/button";
import { Switch } from "../../primitives/switch";
import { ToggleGroup, ToggleGroupItem } from "../../primitives/toggle-group";
import { Segmented } from "../settings/kit";
import { ChoiceCard, PathChip } from "./cards";

export type WorkspaceChoice = "starter" | "open";

const MODES: ThemeModeSetting[] = ["auto", "light", "dark"];
/** Each preset's canvas and accent, so the choice reads at a glance. */
const PRESETS: { id: ThemePreset; swatch: [string, string] }[] = [
  { id: "miica-obsidian", swatch: ["#000000", "#8473FF"] },
  { id: "quiet-studio", swatch: ["#F7F8FA", "#1A73E8"] },
  { id: "warm-paper", swatch: ["#F5EFE3", "#9A4A12"] },
  { id: "high-contrast", swatch: ["#FFFFFF", "#0033CC"] },
];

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
        <div role="radiogroup" aria-label={t("onboarding.workspace")} className="flex flex-col gap-3">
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
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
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
          {/* Four presets do not fit one pill row: a 2×2 grid keeps every name on one line. */}
          <ToggleGroup
            aria-label={t("settings.preset.title")}
            spacing={2}
            value={[prefs.themePreset]}
            onValueChange={([next]) => {
              const preset = PRESETS.find((p) => p.id === next);
              if (preset) onUpdatePrefs({ themePreset: preset.id });
            }}
            className="grid w-full grid-cols-2"
          >
            {PRESETS.map(({ id, swatch }) => (
              <ToggleGroupItem
                key={id}
                value={id}
                className="h-9 justify-start gap-2 rounded-xl border border-divider px-3 text-[12px] text-on-surface-variant hover:bg-surface-hover hover:text-on-surface aria-pressed:border-primary aria-pressed:bg-surface-inset aria-pressed:font-semibold aria-pressed:text-on-surface"
              >
                <span aria-hidden className="flex -space-x-1">
                  {swatch.map((color) => (
                    <span key={color} className="size-3 rounded-full ring-1 ring-outline" style={{ background: color }} />
                  ))}
                </span>
                {t(`settings.preset.${id}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      </section>

      <p className="flex items-center gap-2 px-1 text-xs text-on-surface-muted">
        <Github aria-hidden className="size-3.5" />
        {t("onboarding.github")}
      </p>
    </div>
  );
}
