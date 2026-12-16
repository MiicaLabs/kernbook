import { createContext, useContext, type ReactNode } from "react";
import type { UserPreferences } from "../ports";
import { defaultUserPreferences } from "./preferences";

const PreferencesContext = createContext<UserPreferences>(defaultUserPreferences("en"));

/** Makes the saved preferences readable by editor components (font, line numbers, wrapping, tab size) without prop drilling. */
export function PreferencesProvider({ prefs, children }: { prefs: UserPreferences; children: ReactNode }) {
  return <PreferencesContext.Provider value={prefs}>{children}</PreferencesContext.Provider>;
}

export const usePreferences = () => useContext(PreferencesContext);
