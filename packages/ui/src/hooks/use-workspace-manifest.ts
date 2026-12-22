import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";
import { emptyManifest } from "../lib/manifest-filter";
import type { WorkspaceManifest } from "../ports";

/**
 * The open folder's `.kernbook`. `reload` is any value that changes when it should be read again (the route, so
 * edits made in Settings apply). Renaming writes the display name only; a manifest that exists but cannot be read is
 * never overwritten.
 */
export function useWorkspaceManifest(root: string, reload: unknown) {
  const transport = useTransport();
  const { t } = useI18n();
  const [manifest, setManifest] = useState<WorkspaceManifest | null>(null);

  useEffect(() => {
    if (!root) {
      setManifest(null);
      return;
    }
    let live = true;
    transport.readWorkspaceManifest().then(
      (read) => live && setManifest(read?.manifest ?? null),
      () => live && setManifest(null),
    );
    return () => {
      live = false;
    };
  }, [transport, root, reload]);

  const rename = (name: string) =>
    transport
      .readWorkspaceManifest()
      .then(async (read) => {
        if (read && !read.manifest) return void toast.error(t("tree.renameWorkspaceFailed"));
        const base = read?.manifest ?? emptyManifest();
        const next = { ...base, workspace: { ...base.workspace, name } };
        const result = await transport.writeWorkspaceManifest(next);
        if (result.ok) setManifest(next);
        else toast.error(t("tree.renameWorkspaceFailed"));
      })
      .catch((err) => void toast.error(String(err)));

  return { manifest, rename };
}
