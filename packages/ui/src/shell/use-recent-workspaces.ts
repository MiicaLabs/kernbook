import { useCallback, useEffect, useState } from "react";
import { useTransport } from "../context/transport-context";
import type { RecentWorkspace } from "../ports";
import { guard, type ActiveRoute } from "./notebook-helpers";

/** The recently opened folders, listed by Home, which change whenever a folder is opened. */
export function useRecentWorkspaces(route: ActiveRoute) {
  const transport = useTransport();
  const [workspaces, setWorkspaces] = useState<RecentWorkspace[]>([]);
  const refreshWorkspaces = useCallback(
    () => transport.listRecentWorkspaces().then(setWorkspaces, () => setWorkspaces([])),
    [transport],
  );
  useEffect(() => {
    if (route === "welcome") void refreshWorkspaces();
  }, [route, refreshWorkspaces]);
  const removeRecentWorkspace = (path: string) =>
    guard(transport.removeRecentWorkspace(path).then(refreshWorkspaces));
  return { workspaces, refreshWorkspaces, removeRecentWorkspace };
}
