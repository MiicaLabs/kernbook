import { useEffect, useState } from "react";
import type { ActiveRoute } from "./notebook-helpers";

/** The current page and the page-level state that follows it: palette, find bar, Settings section, history target. */
export function useShellNavigation() {
  const [route, setRoute] = useState<ActiveRoute>("welcome");
  // Bumped by the Git page after a commit, sync or branch switch so the title bar pill re-reads the status.
  const [gitVersion, setGitVersion] = useState(0);
  const bumpGit = () => setGitVersion((v) => v + 1);
  // Bumped whenever a revision may have been recorded, so the history lists read again.
  const [revisionsVersion, setRevisionsVersion] = useState(0);
  const bumpRevisions = () => setRevisionsVersion((v) => v + 1);
  // The revision the Inspector asked the history page to open on.
  const [historyTarget, setHistoryTarget] = useState<number | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [findMode, setFindMode] = useState<"find" | "replace" | null>(null);

  const [settingsSection, setSettingsSection] = useState<"general" | "editor">("general");
  // Settings opened any other way starts on General again.
  useEffect(() => {
    if (route !== "settings") setSettingsSection("general");
  }, [route]);
  const openEditorSettings = () => {
    setSettingsSection("editor");
    setRoute("settings");
  };
  const openHistory = (target: number | null) => {
    setHistoryTarget(target);
    setRoute("git");
  };

  return {
    route,
    setRoute,
    gitVersion,
    bumpGit,
    revisionsVersion,
    bumpRevisions,
    historyTarget,
    openHistory,
    paletteOpen,
    setPaletteOpen,
    findMode,
    setFindMode,
    settingsSection,
    openEditorSettings,
  };
}

export type ShellNavigation = ReturnType<typeof useShellNavigation>;
