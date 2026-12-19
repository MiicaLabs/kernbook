import { Check, Monitor, Moon, SlidersHorizontal, Sun } from "lucide-react";
import { useDark } from "../../lib/theme-store";
import { useI18n } from "../../i18n";
import type { ThemeModeSetting, ThemePreset } from "../../ports";
import { cn } from "../../lib/utils";
import { PRESET_PALETTES, THEME_PRESETS, type Palette } from "../../theme/presets";
import { onRadioGroupKeyDown, Segmented, useSettings, type SettingsSection } from "./kit";

const MODE_ICONS = { auto: Monitor, light: Sun, dark: Moon } as const;

/** Auto, Light or Dark as one pill of radios, like the other single-choice settings. */
function ThemeModeSwitch() {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  return (
    <div
      role="radiogroup"
      aria-label={t("settings.theme.title")}
      data-testid="theme-select"
      onKeyDown={onRadioGroupKeyDown}
      className="flex rounded-full border border-divider bg-surface-inset p-0.5"
    >
      {(["auto", "light", "dark"] as ThemeModeSetting[]).map((mode) => {
        const Icon = MODE_ICONS[mode];
        const active = prefs.themeMode === mode;
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            data-testid={`theme-mode-${mode}`}
            onClick={() => onUpdate({ themeMode: mode })}
            className={cn(
              "flex h-7 items-center gap-1.5 rounded-full px-3.5 text-[12px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary",
              active ? "bg-surface-card font-semibold text-on-surface shadow-xs" : "text-on-surface-variant hover:text-on-surface",
            )}
          >
            <Icon aria-hidden className="size-3.5" />
            {t(`settings.theme.${mode}`)}
          </button>
        );
      })}
    </div>
  );
}

/** A small notebook drawn with one palette: sidebar, a note line, a code cell with its focus border and Run. */
function PresetPreview({ palette, label }: { palette: Palette; label: string }) {
  return (
    <div
      aria-hidden
      data-testid="preset-preview"
      className="flex h-full min-h-40 overflow-hidden rounded-2xl border"
      style={{ background: palette.surface, borderColor: palette.divider }}
    >
      <div className="flex w-1/4 flex-col gap-1.5 p-2.5" style={{ background: palette["surface-panel"], borderRight: `1px solid ${palette.divider}` }}>
        <div className="h-1.5 w-3/4 rounded-full" style={{ background: palette["on-surface-muted"] }} />
        <div className="h-1.5 w-1/2 rounded-full" style={{ background: palette["primary-container"] }} />
        <div className="h-1.5 w-2/3 rounded-full" style={{ background: palette["on-surface-muted"], opacity: 0.5 }} />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3">
        <span className="text-[13px] font-semibold" style={{ color: palette["on-surface"] }}>{label}</span>
        <div className="h-1.5 w-4/5 rounded-full" style={{ background: palette["on-surface-variant"], opacity: 0.6 }} />
        <div className="flex flex-1 flex-col gap-1.5 rounded-xl border p-2" style={{ background: palette["surface-card"], borderColor: palette.primary }}>
          <div className="flex items-center gap-1.5">
            <span className="size-3 rounded-full" style={{ background: palette.primary }} />
            <span className="h-3 w-10 rounded-full" style={{ background: palette["primary-container"] }} />
          </div>
          <div className="flex gap-1">
            <span className="h-1.5 w-1/4 rounded-full" style={{ background: palette["on-amber-container"] }} />
            <span className="h-1.5 w-1/3 rounded-full" style={{ background: palette["on-sky-container"] }} />
          </div>
          <div className="h-1.5 w-1/2 rounded-full" style={{ background: palette["on-emerald-container"] }} />
        </div>
      </div>
    </div>
  );
}

/** The color themes as a list of choices beside a live preview of the chosen one, in the current mode. */
function PresetPicker() {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  const dark = useDark();
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div role="radiogroup" aria-label={t("settings.preset.title")} onKeyDown={onRadioGroupKeyDown} className="flex flex-col gap-1">
        {THEME_PRESETS.map((preset: ThemePreset) => {
          const { light, dark: night } = PRESET_PALETTES[preset];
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
              className={cn(
                "flex items-center gap-3 rounded-xl border px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary",
                active ? "border-primary bg-primary-container/40" : "border-transparent hover:bg-surface-hover",
              )}
            >
              {/* Light half, dark half, and the accent: the preset at a glance in both modes. */}
              <span aria-hidden className="relative size-8 shrink-0 overflow-hidden rounded-full border" style={{ borderColor: light.divider }}>
                <span className="absolute inset-y-0 left-0 w-1/2" style={{ background: light.surface }} />
                <span className="absolute inset-y-0 right-0 w-1/2" style={{ background: night.surface }} />
                <span className="absolute top-1/2 left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ background: dark ? night.primary : light.primary }} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium text-on-surface">{t(`settings.preset.${preset}`)}</span>
                <span className="block truncate text-[12px] text-on-surface-muted">{t(`settings.presetDesc.${preset}`)}</span>
              </span>
              {active && <Check aria-hidden className="size-4 shrink-0 text-primary" />}
            </button>
          );
        })}
      </div>
      <PresetPreview palette={PRESET_PALETTES[prefs.themePreset][dark ? "dark" : "light"]} label={t(`settings.preset.${prefs.themePreset}`)} />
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
    { id: "theme", title: "settings.theme.title", description: "settings.theme.desc", layout: "row", keywords: ["settings.theme.auto", "settings.theme.light", "settings.theme.dark"], control: <ThemeModeSwitch /> },
    { id: "preset", title: "settings.preset.title", description: "settings.preset.desc", keywords: ["settings.preset.miica-obsidian", "settings.preset.quiet-studio", "settings.preset.warm-paper", "settings.preset.high-contrast"], control: <PresetPicker /> },
    { id: "language", title: "settings.language.title", description: "settings.language.desc", layout: "row", rawKeywords: ["English", "Français", "locale"], control: <LocaleSwitcher /> },
    { id: "density", title: "settings.density.title", description: "settings.density.desc", layout: "row", keywords: ["settings.density.comfortable", "settings.density.compact"], control: <Density /> },
    { id: "canvas", title: "settings.canvas.title", description: "settings.canvas.desc", layout: "row", keywords: ["settings.canvas.readable", "settings.canvas.full"], control: <CanvasWidth /> },
    { id: "zoom", title: "settings.zoom.title", description: "settings.zoom.desc", layout: "row", rawKeywords: ["90%", "100%", "110%"], control: <Zoom /> },
    { id: "animations", title: "settings.animations.title", description: "settings.animations.desc", layout: "row", keywords: ["settings.animations.reduced"], control: <Animations /> },
    { id: "contrast", title: "settings.contrast.title", description: "settings.contrast.desc", layout: "row", keywords: ["settings.contrast.high"], control: <Contrast /> },
  ],
};
