import type { UserPreferences } from "../ports";

/** Starred notebooks, kept in the user's Settings. */
export function useFavorites(userPrefs: UserPreferences, updateUserPrefs: (patch: Partial<UserPreferences>) => void) {
  const favorites = userPrefs.favoriteNotebooks;
  const toggleFavorite = (path: string) =>
    updateUserPrefs({
      favoriteNotebooks: favorites.includes(path) ? favorites.filter((p) => p !== path) : [...favorites, path],
    });
  // A starred notebook stays starred under its new name or folder.
  const followPath = (from: string, to: string) =>
    updateUserPrefs({
      favoriteNotebooks: favorites.map((p) => (p === from || p.startsWith(`${from}/`) ? to + p.slice(from.length) : p)),
    });
  return { favorites, toggleFavorite, followPath };
}
