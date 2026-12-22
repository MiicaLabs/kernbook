import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { translate } from "../i18n";
import { defaultUserPreferences, parseUserPreferences } from "../lib/preferences";
import { themeStore } from "../lib/theme-store";
import type { KernbookTransport, UserPreferences } from "../ports";
import { followPreferences } from "../theme/apply";

/** The saved Settings document; an install that predates it starts from its old dark / motion / width flags. */
export async function loadUserPreferences(transport: KernbookTransport): Promise<UserPreferences> {
  const saved = await transport.getUserPreferences();
  if (saved !== null) return parseUserPreferences(saved, navigator.language);
  const legacy = await transport.getPreferences().catch(() => null);
  const migrated = parseUserPreferences(legacy ? JSON.stringify(legacy) : null, navigator.language);
  if (!themeStore.chosen()) return migrated;
  const mode = themeStore.mode();
  return { ...migrated, themeMode: mode === "system" ? "auto" : mode };
}

/** The user's Settings: loaded once, applied to the page, and saved on every change. */
export function useUserPreferences(transport: KernbookTransport) {
  const [userPrefs, setUserPrefs] = useState<UserPreferences>(() => defaultUserPreferences(navigator.language));
  // Settings are applied to the page only once loaded, so the defaults never overwrite a saved theme.
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  // The shortcut handler outlives renders, so it reads the latest preferences through a ref.
  const prefsRef = useRef(userPrefs);
  useEffect(() => {
    loadUserPreferences(transport).then(
      (loaded) => {
        prefsRef.current = loaded;
        setUserPrefs(loaded);
        setPrefsLoaded(true);
      },
      () => setPrefsLoaded(true),
    );
  }, [transport]);
  useEffect(() => {
    if (prefsLoaded) return followPreferences(document.documentElement, userPrefs);
  }, [prefsLoaded, userPrefs]);
  const updateUserPrefs = useCallback(
    (patch: Partial<UserPreferences>) => {
      const next = { ...prefsRef.current, ...patch };
      prefsRef.current = next;
      setUserPrefs(next);
      transport
        .setUserPreferences(JSON.stringify(next))
        .catch((err) => toast.error(translate(prefsRef.current.locale, "app.prefsSaveFailed", { error: String(err) })));
    },
    [transport],
  );
  return { userPrefs, prefsLoaded, updateUserPrefs };
}
