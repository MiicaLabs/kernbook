import type { ThemePreset } from "../ports";

/** The tokens a preview needs to draw a preset without applying it to the page. Kept in step with `styles/tokens.css` by `presets.test.ts`. */
export type PaletteKey =
  | "surface"
  | "surface-panel"
  | "surface-card"
  | "surface-inset"
  | "divider"
  | "outline"
  | "on-surface"
  | "on-surface-variant"
  | "on-surface-muted"
  | "primary"
  | "on-primary"
  | "primary-container"
  | "on-primary-container"
  | "on-emerald-container"
  | "on-amber-container"
  | "on-terracotta-container"
  | "on-sky-container";
export type Palette = Record<PaletteKey, string>;

export const THEME_PRESETS: readonly ThemePreset[] = ["miica-obsidian", "quiet-studio", "warm-paper", "high-contrast"];

export const PRESET_PALETTES: Record<ThemePreset, { light: Palette; dark: Palette }> = {
  "miica-obsidian": {
    light: {
      "surface": "#F7F7F8",
      "surface-panel": "#FFFFFF",
      "surface-card": "#FFFFFF",
      "surface-inset": "#F0F0F2",
      "divider": "#DCDCE0",
      "outline": "#BDBDC3",
      "on-surface": "#19191C",
      "on-surface-variant": "#474749",
      "on-surface-muted": "#5E5E62",
      "primary": "#5A1FD0",
      "on-primary": "#FFFFFF",
      "primary-container": "#EEE9FF",
      "on-primary-container": "#3D129A",
      "on-emerald-container": "#0A6E48",
      "on-amber-container": "#92400E",
      "on-terracotta-container": "#9E3B22",
      "on-sky-container": "#1557B0",
    },
    dark: {
      "surface": "#000000",
      "surface-panel": "#19191C",
      "surface-card": "#0E0E10",
      "surface-inset": "#141416",
      "divider": "#343434",
      "outline": "#474749",
      "on-surface": "#FFFFFF",
      "on-surface-variant": "#BABABB",
      "on-surface-muted": "#A3A3A4",
      "primary": "#8473FF",
      "on-primary": "#0D0628",
      "primary-container": "#2E106A",
      "on-primary-container": "#18A3FA",
      "on-emerald-container": "#8FE59C",
      "on-amber-container": "#FFE08A",
      "on-terracotta-container": "#FFC2A8",
      "on-sky-container": "#9CD6FF",
    },
  },
  "quiet-studio": {
    light: {
      "surface": "#F7F8FA",
      "surface-panel": "#FFFFFF",
      "surface-card": "#FFFFFF",
      "surface-inset": "#F2F4F8",
      "divider": "#E3E7EE",
      "outline": "#CBD2DF",
      "on-surface": "#181C24",
      "on-surface-variant": "#565E6E",
      "on-surface-muted": "#646C7E",
      "primary": "#1A73E8",
      "on-primary": "#FFFFFF",
      "primary-container": "#E8F0FE",
      "on-primary-container": "#174EA6",
      "on-emerald-container": "#0A6E48",
      "on-amber-container": "#92400E",
      "on-terracotta-container": "#9E3B22",
      "on-sky-container": "#1557B0",
    },
    dark: {
      "surface": "#0E1014",
      "surface-panel": "#15181E",
      "surface-card": "#1A1E26",
      "surface-inset": "#11141A",
      "divider": "#252A34",
      "outline": "#424750",
      "on-surface": "#E1E2EB",
      "on-surface-variant": "#A7ABB6",
      "on-surface-muted": "#8D919B",
      "primary": "#8AB4F8",
      "on-primary": "#001B3C",
      "primary-container": "#114784",
      "on-primary-container": "#D5E3FF",
      "on-emerald-container": "#68FCBF",
      "on-amber-container": "#FFDF9F",
      "on-terracotta-container": "#FFDBD2",
      "on-sky-container": "#D4E3FF",
    },
  },
  "warm-paper": {
    light: {
      "surface": "#F5EFE3",
      "surface-panel": "#FBF7EE",
      "surface-card": "#FFFCF5",
      "surface-inset": "#EEE6D6",
      "divider": "#DDD2BA",
      "outline": "#C2B497",
      "on-surface": "#2A2118",
      "on-surface-variant": "#574C3F",
      "on-surface-muted": "#64584A",
      "primary": "#9A4A12",
      "on-primary": "#FFFFFF",
      "primary-container": "#F6E3CC",
      "on-primary-container": "#7A3A0D",
      "on-emerald-container": "#0A6E48",
      "on-amber-container": "#92400E",
      "on-terracotta-container": "#9E3B22",
      "on-sky-container": "#1557B0",
    },
    dark: {
      "surface": "#171310",
      "surface-panel": "#1E1915",
      "surface-card": "#241E19",
      "surface-inset": "#1A1612",
      "divider": "#3A3128",
      "outline": "#5A4E40",
      "on-surface": "#EDE3D3",
      "on-surface-variant": "#C0B4A1",
      "on-surface-muted": "#A89C89",
      "primary": "#E8A864",
      "on-primary": "#3A1D00",
      "primary-container": "#5A3410",
      "on-primary-container": "#FFDDB8",
      "on-emerald-container": "#68FCBF",
      "on-amber-container": "#FFDF9F",
      "on-terracotta-container": "#FFDBD2",
      "on-sky-container": "#D4E3FF",
    },
  },
  "high-contrast": {
    light: {
      "surface": "#FFFFFF",
      "surface-panel": "#FFFFFF",
      "surface-card": "#FFFFFF",
      "surface-inset": "#F2F2F2",
      "divider": "#595959",
      "outline": "#1F1F1F",
      "on-surface": "#000000",
      "on-surface-variant": "#1A1A1A",
      "on-surface-muted": "#333333",
      "primary": "#0033CC",
      "on-primary": "#FFFFFF",
      "primary-container": "#DDE6FF",
      "on-primary-container": "#001A66",
      "on-emerald-container": "#00432B",
      "on-amber-container": "#5C2B00",
      "on-terracotta-container": "#6B1D08",
      "on-sky-container": "#002F6B",
    },
    dark: {
      "surface": "#000000",
      "surface-panel": "#0A0A0A",
      "surface-card": "#0F0F0F",
      "surface-inset": "#050505",
      "divider": "#A6A6A6",
      "outline": "#FFFFFF",
      "on-surface": "#FFFFFF",
      "on-surface-variant": "#F0F0F0",
      "on-surface-muted": "#D6D6D6",
      "primary": "#7FB2FF",
      "on-primary": "#000000",
      "primary-container": "#0A2A66",
      "on-primary-container": "#E0ECFF",
      "on-emerald-container": "#A8F5D0",
      "on-amber-container": "#FFE29A",
      "on-terracotta-container": "#FFD2C4",
      "on-sky-container": "#CFE3FF",
    },
  },
};
