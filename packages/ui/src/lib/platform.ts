/** The OS family the shortcuts follow. Anything that is not Linux (macOS, jsdom, unknown) uses the Mac conventions. */
export type Platform = "mac" | "linux";

/** Read on every call so a changed `navigator.platform` (tests, remote sessions) is honoured. */
export function currentPlatform(): Platform {
  if (typeof navigator === "undefined") return "mac";
  // `platform` is "Linux x86_64" in WebKitGTK; the user agent is not used, since jsdom reports the host's.
  return /linux|x11/i.test(navigator.platform) ? "linux" : "mac";
}

export const isLinux = () => currentPlatform() === "linux";
export const isMac = () => currentPlatform() === "mac";

/** The primary modifier: ⌘ on macOS, Ctrl on Linux. */
export const modKey = () => (isLinux() ? "Ctrl" : "⌘");

/** True when `e` holds the primary modifier of this OS (metaKey on macOS, ctrlKey on Linux). */
export const hasModKey = (e: Pick<KeyboardEvent, "metaKey" | "ctrlKey">) => (isLinux() ? e.ctrlKey : e.metaKey);
