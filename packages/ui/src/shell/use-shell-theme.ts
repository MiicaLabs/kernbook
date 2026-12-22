import { useCallback, useEffect } from "react";
import { useTransport } from "../context/transport-context";
import { themeStore, useDark, useThemeMode } from "../lib/theme-store";
import type { UserPreferences } from "../ports";

/** Light or dark: Settings own the theme, and the native window chrome follows the mode, including `system`. */
export function useShellTheme(updateUserPrefs: (patch: Partial<UserPreferences>) => void) {
  const transport = useTransport();
  const themeMode = useThemeMode();
  const dark = useDark();
  const toggleDark = useCallback(
    () => updateUserPrefs({ themeMode: themeStore.dark() ? "light" : "dark" }),
    [updateUserPrefs],
  );
  useEffect(() => {
    transport.setWindowTheme(themeMode).catch(() => {});
  }, [transport, themeMode]);
  return { dark, toggleDark };
}
