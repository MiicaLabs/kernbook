import { useWorkspaceManifest } from "../hooks/use-workspace-manifest";
import { useI18n } from "../i18n";
import { isIgnored } from "../lib/manifest-filter";
import type { UserPreferences, WorkspaceFile } from "../ports";
import { basename, type ActiveRoute } from "./notebook-helpers";

/**
 * The open folder's `.kernbook`, read again after each navigation so edits made in Settings apply: its name, the paths
 * it hides and the default language that wins over the personal one inside its folder.
 */
export function useWorkspaceConfig({
  workspaceDir,
  route,
  files,
  userPrefs,
}: {
  workspaceDir: string | undefined;
  route: ActiveRoute;
  files: WorkspaceFile[];
  userPrefs: UserPreferences;
}) {
  const { t } = useI18n();
  const manifestRoot = workspaceDir ?? "";
  const { manifest, rename: renameWorkspace } = useWorkspaceManifest(manifestRoot, route);
  const ignorePaths = manifest?.workspace.ignore_paths ?? [];
  const visibleFiles = files.filter((f) => !isIgnored(manifestRoot, f.path, ignorePaths));
  const effectivePrefs: UserPreferences = {
    ...userPrefs,
    defaultCellLanguage: manifest?.workspace.default_language ?? userPrefs.defaultCellLanguage,
  };
  const workspaceName = manifest?.workspace.name || basename(workspaceDir ?? "") || t("app.workspace");
  return { manifest, renameWorkspace, ignorePaths, visibleFiles, effectivePrefs, workspaceName };
}

export type WorkspaceConfig = ReturnType<typeof useWorkspaceConfig>;
