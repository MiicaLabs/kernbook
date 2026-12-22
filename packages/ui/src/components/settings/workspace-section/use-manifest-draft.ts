import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../../../context/transport-context";
import { useI18n } from "../../../i18n";
import type { ManifestDiagnostic, WorkspaceManifest } from "../../../ports";

/** Splits the ignore list as typed, one path per line, dropping blank lines. */
export const ignoreLines = (text: string) => text.split("\n").map((l) => l.trim()).filter(Boolean);

/** The workspace manifest being edited: loaded for the open workspace, edited as a draft, then written back with its diagnostics. */
export function useManifestDraft(workspacePath: string | null | undefined) {
  const { t } = useI18n();
  const transport = useTransport();
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<WorkspaceManifest | null>(null);
  const [ignoreText, setIgnoreText] = useState("");
  const [diagnostics, setDiagnostics] = useState<ManifestDiagnostic[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!workspacePath) return;
    let alive = true;
    transport.readWorkspaceManifest().then(
      (result) => {
        if (!alive) return;
        setLoaded(true);
        setDiagnostics(result?.diagnostics ?? []);
        const manifest = result?.manifest ?? null;
        setDraft(manifest);
        setIgnoreText(manifest?.workspace.ignore_paths.join("\n") ?? "");
      },
      () => alive && setLoaded(true),
    );
    return () => {
      alive = false;
    };
  }, [transport, workspacePath]);

  const edit = (patch: Partial<WorkspaceManifest["workspace"]>) =>
    setDraft((d) => d && { ...d, workspace: { ...d.workspace, ...patch } });

  const save = async () => {
    if (!draft) return;
    const manifest: WorkspaceManifest = {
      ...draft,
      workspace: { ...draft.workspace, ignore_paths: ignoreLines(ignoreText) },
    };
    setSaving(true);
    try {
      const result = await transport.writeWorkspaceManifest(manifest);
      setDiagnostics(result.diagnostics);
      if (result.ok) {
        setDraft(manifest);
        toast.success(t("settings.manifest.saved"));
      } else {
        toast.error(t("settings.manifest.saveFailed"));
      }
    } catch (err) {
      toast.error(String(err));
    } finally {
      setSaving(false);
    }
  };

  return { loaded, draft, setDraft, ignoreText, setIgnoreText, diagnostics, saving, edit, save };
}
