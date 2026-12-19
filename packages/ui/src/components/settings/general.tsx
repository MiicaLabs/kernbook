import { SlidersHorizontal } from "lucide-react";
import { useI18n } from "../../i18n";
import type { ThemeModeSetting, ThemePreset } from "../../ports";
import { cn } from "../../lib/utils";
import { PRESET_PALETTES, THEME_PRESETS, type Palette } from "../../theme/presets";
import { onRadioGroupKeyDown, Segmented, useSettings, type SettingsSection } from "./kit";

/** A tiny window drawn with the tokens of one palette: sidebar, title bar and a cell. */
function WindowThumb({ palette }: { palette: Palette }) {
  return (
    <div aria-hidden className="flex h-12 w-full overflow-hidden rounded-md border" style={{ background: palette.surface, borderColor: palette.divider }}>
      <div className="w-1/4" style={{ background: palette["surface-panel"], borderRight: `1px solid ${palette.divider}` }} />
      <div className="flex flex-1 flex-col gap-1 p-1.5">
        <div className="h-1.5 w-1/2 rounded-full" style={{ background: palette["on-surface-muted"] }} />
        <div className="flex-1 rounded-sm" style={{ background: palette["surface-card"], border: `1px solid ${palette.divider}` }}>
          <div className="m-1 h-1 w-2/3 rounded-full" style={{ background: palette.primary }} />
        </div>
      </div>
    </div>
  );
}

const cardClass = (active: boolean) =>
  cn(
    "flex flex-col gap-2 rounded-[10px] border bg-surface-card p-2 text-left text-[12px] text-on-surface transition-colors hover:bg-surface-hover",
    active ? "border-primary ring-2 ring-primary" : "border-divider",
  );

function ThemeModeCards() {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  const palettes = PRESET_PALETTES[prefs.themePreset];
  const modes: { id: ThemeModeSetting; label: string; thumb: React.ReactNode }[] = [
    {
      id: "auto",
      label: t("settings.theme.auto"),
      // Half light, half dark: the card follows the system.
      thumb: (
        <div className="grid grid-cols-2 gap-0.5">
          <div className="overflow-hidden rounded-l-md"><WindowThumb palette={palettes.light} /></div>
          <div className="overflow-hidden rounded-r-md"><WindowThumb palette={palettes.dark} /></div>
        </div>
      ),
    },
    { id: "light", label: t("settings.theme.light"), thumb: <WindowThumb palette={palettes.light} /> },
    { id: "dark", label: t("settings.theme.dark"), thumb: <WindowThumb palette={palettes.dark} /> },
  ];
  return (
    <div role="radiogroup" aria-label={t("settings.theme.title")} data-testid="theme-select" onKeyDown={onRadioGroupKeyDown} className="grid grid-cols-3 gap-2">
      {modes.map((mode) => (
        <button
          key={mode.id}
          type="button"
          role="radio"
          aria-checked={prefs.themeMode === mode.id}
          tabIndex={prefs.themeMode === mode.id ? 0 : -1}
          data-testid={`theme-mode-${mode.id}`}
          onClick={() => onUpdate({ themeMode: mode.id })}
          className={cardClass(prefs.themeMode === mode.id)}
        >
          {mode.thumb}
          <span className="font-medium">{mode.label}</span>
        </button>
      ))}
    </div>
  );
}

const PRESET_ACCENTS = ["primary", "on-emerald-container", "on-amber-container", "on-terracotta-container"] as const;

function PresetCards() {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  return (
    <div role="radiogroup" aria-label={t("settings.preset.title")} onKeyDown={onRadioGroupKeyDown} className="grid grid-cols-2 gap-2">
      {THEME_PRESETS.map((preset: ThemePreset) => {
        const light = PRESET_PALETTES[preset].light;
        const dark = PRESET_PALETTES[preset].dark;
        const active = prefs.themePreset === preset;
        return (
          <button
            key={preset}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            data-testid={`theme-preset-${preset}`}
            onClick={() => onUpdate({ themePreset: preset })}
            className={cardClass(active)}
          >
            <div className="flex h-12 items-center justify-between rounded-md border px-2" style={{ background: light.surface, borderColor: light.divider }}>
              <span className="text-[18px] font-semibold" style={{ color: light["on-surface"] }}>Aa</span>
              <span aria-hidden className="flex gap-1">
                {PRESET_ACCENTS.map((key) => (
                  <span key={key} className="size-3 rounded-full border" style={{ background: light[key], borderColor: light.divider }} />
                ))}
              </span>
            </div>
            <div aria-hidden className="flex h-2 overflow-hidden rounded-full">
              {[light.surface, light["surface-card"], dark.surface, dark["surface-card"]].map((color, i) => (
                <span key={i} className="flex-1" style={{ background: color }} />
              ))}
            </div>
            <span className="font-medium">{t(`settings.preset.${preset}`)}</span>
          </button>
        );
      })}
    </div>
  );
}

function LocaleSwitcher() {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  return (
    <Segmented
      label={t("settings.language.title")}
      testId="locale-switcher"
      value={prefs.locale}
      onChange={(locale) => onUpdate({ locale })}
      options={[
        { value: "en", label: t("settings.language.en"), testId: "locale-en" },
        { value: "fr", label: t("settings.language.fr"), testId: "locale-fr" },
      ]}
    />
  );
}

function PrefSegmented<K extends "uiDensity" | "canvasWidth" | "uiZoom" | "animationsMode" | "contrastMode">({
  field,
  label,
  options,
}: {
  field: K;
  label: string;
  options: { value: ReturnType<typeof useSettings>["prefs"][K]; label: string }[];
}) {
  const { prefs, onUpdate } = useSettings();
  return (
    <Segmented
      label={label}
      testId={`pref-${field}`}
      value={prefs[field]}
      options={options.map((o) => ({ ...o, testId: `pref-${field}-${o.value}` }))}
      onChange={(value) => onUpdate({ [field]: value } as Partial<ReturnType<typeof useSettings>["prefs"]>)}
    />
  );
}

function Density() {
  const { t } = useI18n();
  return (
    <PrefSegmented
      field="uiDensity"
      label={t("settings.density.title")}
      options={[
        { value: "comfortable", label: t("settings.density.comfortable") },
        { value: "compact", label: t("settings.density.compact") },
      ]}
    />
  );
}

function CanvasWidth() {
  const { t } = useI18n();
  return (
    <PrefSegmented
      field="canvasWidth"
      label={t("settings.canvas.title")}
      options={[
        { value: "readable", label: t("settings.canvas.readable") },
        { value: "full", label: t("settings.canvas.full") },
      ]}
    />
  );
}

function Zoom() {
  const { t } = useI18n();
  return (
    <PrefSegmented
      field="uiZoom"
      label={t("settings.zoom.title")}
      options={[90, 100, 110].map((value) => ({ value: value as 90 | 100 | 110, label: `${value}%` }))}
    />
  );
}

function Animations() {
  const { t } = useI18n();
  return (
    <PrefSegmented
      field="animationsMode"
      label={t("settings.animations.title")}
      options={[
        { value: "system", label: t("settings.animations.system") },
        { value: "reduced", label: t("settings.animations.reduced") },
        { value: "default", label: t("settings.animations.default") },
      ]}
    />
  );
}

function Contrast() {
  const { t } = useI18n();
  return (
    <PrefSegmented
      field="contrastMode"
      label={t("settings.contrast.title")}
      options={[
        { value: "system", label: t("settings.contrast.system") },
        { value: "high", label: t("settings.contrast.high") },
        { value: "default", label: t("settings.contrast.default") },
      ]}
    />
  );
}

export const generalSection: SettingsSection = {
  id: "general",
  label: "settings.section.general",
  icon: SlidersHorizontal,
  items: [
    { id: "theme", title: "settings.theme.title", description: "settings.theme.desc", keywords: ["settings.theme.auto", "settings.theme.light", "settings.theme.dark"], control: <ThemeModeCards /> },
    { id: "preset", title: "settings.preset.title", description: "settings.preset.desc", keywords: ["settings.preset.miica-obsidian", "settings.preset.quiet-studio", "settings.preset.warm-paper", "settings.preset.high-contrast"], control: <PresetCards /> },
    { id: "language", title: "settings.language.title", description: "settings.language.desc", layout: "row", rawKeywords: ["English", "Français", "locale"], control: <LocaleSwitcher /> },
    { id: "density", title: "settings.density.title", description: "settings.density.desc", layout: "row", keywords: ["settings.density.comfortable", "settings.density.compact"], control: <Density /> },
    { id: "canvas", title: "settings.canvas.title", description: "settings.canvas.desc", layout: "row", keywords: ["settings.canvas.readable", "settings.canvas.full"], control: <CanvasWidth /> },
    { id: "zoom", title: "settings.zoom.title", description: "settings.zoom.desc", layout: "row", rawKeywords: ["90%", "100%", "110%"], control: <Zoom /> },
    { id: "animations", title: "settings.animations.title", description: "settings.animations.desc", layout: "row", keywords: ["settings.animations.reduced"], control: <Animations /> },
    { id: "contrast", title: "settings.contrast.title", description: "settings.contrast.desc", layout: "row", keywords: ["settings.contrast.high"], control: <Contrast /> },
  ],
};
