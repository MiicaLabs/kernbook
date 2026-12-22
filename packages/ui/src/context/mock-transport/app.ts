import type { AppTransport, BackgroundTaskTransport, DependencyTransport } from "../../ports";
import { mock } from "./state";

export const mockApp: AppTransport = {
  getAppVersion: async () => "0.0.0-dev",
  getOnboardingCompleted: async () => mock.onboarded,
  setOnboardingCompleted: async () => void (mock.onboarded = true),
  getPreferences: async () => mock.prefs,
  setPreferences: async (prefs) => void (mock.prefs = prefs),
  getUserPreferences: async () => mock.userPrefs,
  setUserPreferences: async (json) => void (mock.userPrefs = json),
  setWindowTheme: async () => {},
  openExternalUrl: async () => {},
  getCacheStats: async () => ({ output_cache_path: "", output_cache_bytes: 0, runtime_caches: [] }),
  clearOutputCache: async () => 0,
  checkForUpdates: async () => ({
    status: "unavailable",
    current_version: "0.0.0-dev",
    latest_version: null,
    release_url: null,
    published_at: null,
  }),
  setCloseHandler: () => {},
  quitApp: async () => {},
};

export const mockBackground: BackgroundTaskTransport = {
  startBackgroundTask: async () => {},
  stopBackgroundTask: async () => {},
  restartBackgroundTask: async () => {},
  listBackgroundTasks: async () => [],
};

export const mockDependencies: DependencyTransport = {
  syncDependencies: async () => ({ restartRequired: false, statuses: [] }),
  getDependencyStatus: async () => [],
  onDependencyStatusChanged: () => () => {},
};
