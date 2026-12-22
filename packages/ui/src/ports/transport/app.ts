import type { AppPreferences, ThemeMode, UpdateCheckResult } from "../preferences";
import type { CacheStats } from "../workspace";

/** The app shell: version, onboarding, preferences, window, storage, updates and quitting. */
export interface AppTransport {
  /** The app's version as `major.minor.patch`, read from the host. */
  getAppVersion(): Promise<string>;
  /** Whether the first-launch screen is done with; true for an install that predates it. */
  getOnboardingCompleted(): Promise<boolean>;
  setOnboardingCompleted(): Promise<void>;
  getPreferences(): Promise<AppPreferences>;
  setPreferences(prefs: AppPreferences): Promise<void>;
  /** The saved preferences JSON (any older shape), or null before the first save. */
  getUserPreferences(): Promise<string | null>;
  setUserPreferences(json: string): Promise<void>;
  /** Tells the host the theme, so the native window chrome follows it; `"system"` follows the OS. */
  setWindowTheme(mode: ThemeMode): Promise<void>;
  /** Opens an `http://` or `https://` URL in the system browser; rejects any other scheme. */
  openExternalUrl(url: string): Promise<void>;

  getCacheStats(): Promise<CacheStats>;
  /** Clears cached cell outputs only; notebooks and secrets are never touched. Returns the bytes freed. */
  clearOutputCache(): Promise<number>;
  checkForUpdates(): Promise<UpdateCheckResult>;

  /** While set, closing the window calls `handler` instead of closing; call `quitApp` to close for real. */
  setCloseHandler(handler: (() => void) | null): void;
  quitApp(): Promise<void>;
}
