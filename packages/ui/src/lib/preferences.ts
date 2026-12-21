import type {
  CodeLanguage,
  GitPullStrategy,
  JsPackageManager,
  Locale,
  ThemeModeSetting,
  ThemePreset,
  UserPreferences,
} from "../ports";

export const CODE_FONT_PRESETS = ["system", "JetBrains Mono", "Fira Code"] as const;
const MAX_FONT_LENGTH = 40;

/** Keeps letters, digits, spaces and hyphens, so the name can sit in a quoted CSS font stack without escaping it. */
export function sanitizeCodeFontFamily(input: string): string {
  const clean = input.replace(/[^a-zA-Z0-9 -]/g, "").replace(/ {2,}/g, " ").trim().slice(0, MAX_FONT_LENGTH).trim();
  return clean === "" ? "system" : clean;
}

/** The first launch follows the OS language: French when it starts with `fr`, English otherwise. */
export const detectLocale = (navigatorLanguage?: string | null): Locale =>
  /^fr\b/i.test(navigatorLanguage ?? "") ? "fr" : "en";

export function defaultUserPreferences(navigatorLanguage?: string | null): UserPreferences {
  return {
    locale: detectLocale(navigatorLanguage),
    themeMode: "auto",
    themePreset: "quiet-studio",
    uiDensity: "comfortable",
    canvasWidth: "readable",
    uiZoom: 100,
    animationsMode: "system",
    contrastMode: "system",
    codeFontFamily: "system",
    codeFontSize: 14,
    defaultCellLanguage: "rust",
    defaultMarkdownMode: "rich",
    showLineNumbers: false,
    wordWrap: false,
    autoSave: true,
    tabSize: 4,
    prewarmRustKernel: true,
    gitPullStrategy: "ff_only",
    jsPackageManager: "pnpm",
    checkForUpdatesOnStartup: true,
    favoriteNotebooks: [],
  };
}

const oneOf = <T extends string | number>(allowed: readonly T[], value: unknown): T | undefined =>
  allowed.find((candidate) => candidate === value);
const bool = (value: unknown) => (typeof value === "boolean" ? value : undefined);
const MAX_FAVORITES = 50;
/** Distinct non-empty strings, at most MAX_FAVORITES; anything else is dropped. */
const paths = (value: unknown) =>
  Array.isArray(value)
    ? [...new Set(value.filter((p): p is string => typeof p === "string" && p !== ""))].slice(0, MAX_FAVORITES)
    : undefined;

const THEME_MODES: readonly ThemeModeSetting[] = ["auto", "light", "dark"];
const PRESETS: readonly ThemePreset[] = ["miica-obsidian", "quiet-studio", "warm-paper", "high-contrast"];
export const CODE_LANGUAGES: readonly CodeLanguage[] = ["rust", "python", "sql", "ts", "js", "go"];
const STRATEGIES: readonly GitPullStrategy[] = ["ff_only", "rebase"];
export const JS_PACKAGE_MANAGERS: readonly JsPackageManager[] = ["pnpm", "npm", "bun", "deno"];

/**
 * Merges the saved document over the defaults, field by field: a value of the wrong type or outside its
 * set falls back to the default. Older documents (`dark`, `reduceMotion`, `fullWidth`) are migrated; the
 * removed execution counter keys and any unknown key are dropped. Never throws.
 */
export function parseUserPreferences(json: string | null, navigatorLanguage?: string | null): UserPreferences {
  const base = defaultUserPreferences(navigatorLanguage);
  let raw: Record<string, unknown>;
  try {
    const parsed: unknown = json === null ? null : JSON.parse(json);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return base;
    raw = parsed as Record<string, unknown>;
  } catch {
    return base;
  }

  // Legacy keys only fill what the new keys leave unset.
  const legacy: Partial<UserPreferences> = {};
  if (typeof raw.dark === "boolean") legacy.themeMode = raw.dark ? "dark" : "auto";
  if (raw.reduceMotion === true) legacy.animationsMode = "reduced";
  if (raw.fullWidth === true) legacy.canvasWidth = "full";

  const fontFamily = typeof raw.codeFontFamily === "string" ? sanitizeCodeFontFamily(raw.codeFontFamily) : undefined;
  const parsed: Partial<UserPreferences> = {
    locale: oneOf(["en", "fr"], raw.locale),
    themeMode: oneOf(THEME_MODES, raw.themeMode),
    themePreset: oneOf(PRESETS, raw.themePreset),
    uiDensity: oneOf(["comfortable", "compact"], raw.uiDensity),
    canvasWidth: oneOf(["readable", "full"], raw.canvasWidth),
    uiZoom: oneOf([90, 100, 110], raw.uiZoom),
    animationsMode: oneOf(["system", "reduced", "default"], raw.animationsMode),
    contrastMode: oneOf(["system", "high", "default"], raw.contrastMode),
    codeFontFamily: fontFamily,
    codeFontSize: oneOf([13, 14, 15], raw.codeFontSize),
    defaultCellLanguage: oneOf(CODE_LANGUAGES, raw.defaultCellLanguage),
    defaultMarkdownMode: oneOf(["rich", "raw"], raw.defaultMarkdownMode),
    showLineNumbers: bool(raw.showLineNumbers),
    wordWrap: bool(raw.wordWrap),
    autoSave: bool(raw.autoSave),
    tabSize: oneOf([2, 4], raw.tabSize),
    prewarmRustKernel: bool(raw.prewarmRustKernel),
    gitPullStrategy: oneOf(STRATEGIES, raw.gitPullStrategy),
    jsPackageManager: oneOf(JS_PACKAGE_MANAGERS, raw.jsPackageManager),
    checkForUpdatesOnStartup: bool(raw.checkForUpdatesOnStartup),
    favoriteNotebooks: paths(raw.favoriteNotebooks),
  };

  const merged: Record<string, unknown> = { ...base, ...legacy };
  for (const [key, value] of Object.entries(parsed)) if (value !== undefined) merged[key] = value;
  return merged as unknown as UserPreferences;
}
