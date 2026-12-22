import type { JsPackageManager } from "./dependencies";
import type { GitPullStrategy } from "./git";

export type ThemeMode = "system" | "light" | "dark";

/** Preferences the host saves and restores between launches. */
export interface AppPreferences {
  dark: boolean;
  reduceMotion: boolean;
  fullWidth: boolean;
  showCounters: boolean;
}

export interface UpdateCheckResult {
  status: "up_to_date" | "update_available" | "unavailable";
  current_version: string;
  latest_version: string | null;
  release_url: string | null;
  published_at: string | null;
}

export type Locale = "en" | "fr";
export type ThemePreset = "miica-obsidian" | "quiet-studio" | "warm-paper" | "high-contrast";
export type StarterTemplate = "welcome" | "runbook" | "blank";
export type ThemeModeSetting = "auto" | "light" | "dark";
export type CodeLanguage = "rust" | "python" | "sql" | "ts" | "js" | "go";

/** Everything Settings controls. Saved as one JSON document by the host; the UI owns defaults and migration. */
export interface UserPreferences {
  locale: Locale;
  themeMode: ThemeModeSetting;
  themePreset: ThemePreset;
  uiDensity: "comfortable" | "compact";
  canvasWidth: "readable" | "full";
  uiZoom: 90 | 100 | 110;
  animationsMode: "system" | "reduced" | "default";
  contrastMode: "system" | "high" | "default";
  /** `"system"`, one of the presets, or a custom name already sanitized to `[a-zA-Z0-9 -]`. */
  codeFontFamily: string;
  codeFontSize: 13 | 14 | 15;
  defaultCellLanguage: CodeLanguage;
  defaultMarkdownMode: "rich" | "raw";
  showLineNumbers: boolean;
  wordWrap: boolean;
  /** Writes an edited notebook to its file shortly after the last edit, in a trusted workspace. */
  autoSave: boolean;
  tabSize: 2 | 4;
  prewarmRustKernel: boolean;
  gitPullStrategy: GitPullStrategy;
  /** Installs JavaScript and TypeScript packages; `pnpm` unless changed. */
  jsPackageManager: JsPackageManager;
  checkForUpdatesOnStartup: boolean;
  /** Absolute paths of the starred notebooks, pinned on top of Welcome and the sidebar, in starring order. */
  favoriteNotebooks: string[];
}
