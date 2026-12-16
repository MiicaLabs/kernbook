import { FolderCog } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import { formatBytes } from "../../lib/format-bytes";
import type { CacheStats, ManifestDiagnostic, ManifestLanguage, WorkspaceManifest } from "../../ports";
import { Button } from "../../primitives/button";
import { Input } from "../../primitives/input";
import { Textarea } from "../../primitives/textarea";
import { ToggleGroup, ToggleGroupItem } from "../../primitives/toggle-group";
import { ConfirmDialog } from "../ConfirmDialog";
import { Segmented, useSettings, type SettingsSection } from "./kit";

const LANGUAGES: ManifestLanguage[] = ["rust", "python", "sql", "ts", "js", "go"];
const LANGUAGE_LABEL = { rust: "lang.rust", python: "lang.python", sql: "lang.sql", ts: "lang.ts", js: "lang.js", go: "lang.go" } as const;

const emptyManifest = (): WorkspaceManifest => ({
  schema_version: 1,
  workspace: { name: null, description: null, default_language: null, ignore_paths: [] },
  runtimes: { enabled: [...LANGUAGES] },
  sync: { default_branch: null, auto_fetch: false },
});

const blankToNull = (text: string) => (text.trim() === "" ? null : text.trim());

/** The messages for one field of the manifest, and for everything under it (`workspace.ignore_paths` belongs to `workspace`). */
function Issues({ diagnostics, field }: { diagnostics: ManifestDiagnostic[]; field: string | null }) {
  const { t } = useI18n();
  const own = diagnostics.filter((d) => (field === null ? d.field === null : d.field === field));
  return (
    <>
      {own.map((d, i) => (
        <p key={i} role="alert" data-testid="manifest-diagnostic" className="text-[12px] text-on-error-container">
          {d.level === "error" ? t("settings.manifest.error") : t("settings.manifest.warning")}: {d.message}
        </p>
      ))}
    </>
  );
}

function ManifestEditor() {
  const { t } = useI18n();
  const transport = useTransport();
  const { workspacePath } = useSettings();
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
      workspace: { ...draft.workspace, ignore_paths: ignoreText.split("\n").map((l) => l.trim()).filter(Boolean) },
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

  if (!workspacePath) return <p className="text-[12px] text-on-surface-muted">{t("settings.manifest.noWorkspace")}</p>;
  if (!loaded) return null;

  if (!draft) {
    return (
      <div className="flex flex-col gap-2">
        {diagnostics.length > 0 ? (
          <>
            <p className="text-[12px] text-on-surface-variant">{t("settings.manifest.readIssues")}</p>
            <Issues diagnostics={diagnostics} field={null} />
          </>
        ) : (
          <p className="text-[12px] text-on-surface-variant">{t("settings.manifest.none")}</p>
        )}
        <Button
          variant="outline"
          data-testid="manifest-create"
          onClick={() => setDraft(emptyManifest())}
          className="h-8 w-fit rounded-full border-divider bg-surface-inset px-3 text-xs"
        >
          {t("settings.manifest.create")}
        </Button>
      </div>
    );
  }

  const invalid = (field: string) => diagnostics.some((d) => d.field === field && d.level === "error") || undefined;
  return (
    <div className="flex flex-col gap-3" data-testid="manifest-editor">
      <label className="flex flex-col gap-1 text-[12px] text-on-surface-variant">
        {t("settings.manifest.name")}
        <Input
          data-testid="manifest-name"
          aria-invalid={invalid("workspace.name")}
          value={draft.workspace.name ?? ""}
          onChange={(e) => edit({ name: blankToNull(e.target.value) })}
          className="h-8 bg-surface-inset text-[13px]"
        />
        <Issues diagnostics={diagnostics} field="workspace.name" />
      </label>
      <label className="flex flex-col gap-1 text-[12px] text-on-surface-variant">
        {t("settings.manifest.description")}
        <Input
          data-testid="manifest-description"
          aria-invalid={invalid("workspace.description")}
          value={draft.workspace.description ?? ""}
          onChange={(e) => edit({ description: blankToNull(e.target.value) })}
          className="h-8 bg-surface-inset text-[13px]"
        />
        <Issues diagnostics={diagnostics} field="workspace.description" />
      </label>
      <div className="flex flex-col gap-1 text-[12px] text-on-surface-variant">
        {t("settings.manifest.defaultLanguage")}
        <Segmented
          label={t("settings.manifest.defaultLanguage")}
          testId="manifest-default-language"
          value={draft.workspace.default_language ?? ""}
          onChange={(value) => edit({ default_language: value === "" ? null : (value as ManifestLanguage) })}
          options={[
            { value: "", label: t("settings.manifest.noDefault") },
            ...LANGUAGES.map((l) => ({ value: l as string, label: t(LANGUAGE_LABEL[l]) })),
          ]}
        />
        <Issues diagnostics={diagnostics} field="workspace.default_language" />
      </div>
      <label className="flex flex-col gap-1 text-[12px] text-on-surface-variant">
        {t("settings.manifest.ignore")}
        <Textarea
          data-testid="manifest-ignore"
          aria-invalid={invalid("workspace.ignore_paths")}
          value={ignoreText}
          onChange={(e) => setIgnoreText(e.target.value)}
          className="min-h-16 bg-surface-inset font-mono text-[12px]"
        />
        <Issues diagnostics={diagnostics} field="workspace.ignore_paths" />
      </label>
      <div className="flex flex-col gap-1 text-[12px] text-on-surface-variant">
        {t("settings.manifest.runtimes")}
        <ToggleGroup
          multiple
          aria-label={t("settings.manifest.runtimes")}
          data-testid="manifest-runtimes"
          spacing={0.5}
          value={draft.runtimes.enabled}
          className="flex-wrap rounded-full border border-divider bg-surface-inset p-0.5"
          onValueChange={(enabled) => setDraft((d) => d && { ...d, runtimes: { enabled: enabled as ManifestLanguage[] } })}
        >
          {LANGUAGES.map((l) => (
            <ToggleGroupItem
              key={l}
              value={l}
              data-testid={`manifest-runtime-${l}`}
              className="h-6 rounded-full px-3 text-[11px] text-on-surface-variant hover:bg-transparent aria-pressed:bg-surface-card aria-pressed:font-semibold aria-pressed:text-on-surface aria-pressed:shadow-xs"
            >
              {t(LANGUAGE_LABEL[l])}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Issues diagnostics={diagnostics} field="runtimes.enabled" />
      </div>
      {/* Anything the file reports that no field above shows (the whole file, sync settings, unknown keys). */}
      {diagnostics
        .filter((d) => !d.field || !/^(workspace\.(name|description|default_language|ignore_paths)|runtimes\.enabled)$/.test(d.field))
        .map((d, i) => (
          <p key={i} role="alert" data-testid="manifest-diagnostic" className="text-[12px] text-on-error-container">
            {d.level === "error" ? t("settings.manifest.error") : t("settings.manifest.warning")}
            {d.field ? ` (${d.field})` : ""}: {d.message}
          </p>
        ))}
      <Button
        data-testid="manifest-save"
        disabled={saving}
        onClick={() => void save()}
        className="h-8 w-fit rounded-full bg-primary px-4 text-xs text-on-primary hover:opacity-90"
      >
        {t("settings.manifest.save")}
      </Button>
    </div>
  );
}

function DefaultFolder() {
  const { t } = useI18n();
  const { defaultFolder, onChooseFolder } = useSettings();
  return (
    <div className="flex min-w-0 items-center gap-2">
      <code className="truncate text-[12px] text-on-surface" title={defaultFolder}>
        {defaultFolder}
      </code>
      <Button variant="outline" onClick={onChooseFolder} className="h-auto shrink-0 rounded-full border-divider bg-surface-inset px-3 py-1 text-xs">
        {t("settings.change")}
      </Button>
    </div>
  );
}

function Caches() {
  const { t } = useI18n();
  const transport = useTransport();
  const [stats, setStats] = useState<CacheStats | null>(null);
  const [rustBytes, setRustBytes] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);

  const refresh = useCallback(() => {
    transport.getCacheStats().then(setStats, () => setStats(null));
    transport.getRustCacheStatus().then((s) => setRustBytes(s.exists ? s.bytes : 0), () => setRustBytes(null));
  }, [transport]);
  useEffect(refresh, [refresh]);

  const clearOutput = async () => {
    setConfirming(false);
    try {
      toast.success(t("settings.caches.cleared", { size: formatBytes(await transport.clearOutputCache()) }));
    } catch (err) {
      toast.error(String(err));
    }
    refresh();
  };
  const clearRust = async () => {
    try {
      toast.success(t("settings.caches.rustCleared", { size: formatBytes(await transport.clearRustCache()) }));
    } catch (err) {
      toast.error(String(err));
    }
    refresh();
  };

  if (!stats) return <p className="text-[12px] text-on-surface-muted">{t("settings.caches.loading")}</p>;
  return (
    <div className="flex flex-col gap-2" data-testid="cache-stats">
      <CacheRow label={t("settings.caches.output")} path={stats.output_cache_path} bytes={stats.output_cache_bytes}>
        <Button
          variant="outline"
          data-testid="cache-clear-output"
          onClick={() => setConfirming(true)}
          className="h-7 shrink-0 rounded-full border-divider bg-surface-inset px-3 text-xs"
        >
          {t("settings.caches.clear")}
        </Button>
      </CacheRow>
      {stats.runtime_caches.map((cache) => (
        <CacheRow key={cache.path} label={cache.label} path={cache.path} bytes={cache.bytes} />
      ))}
      {rustBytes !== null && rustBytes > 0 && (
        <CacheRow label={t("settings.caches.rust")} bytes={rustBytes}>
          <Button
            variant="outline"
            data-testid="cache-clear-rust"
            onClick={() => void clearRust()}
            className="h-7 shrink-0 rounded-full border-divider bg-surface-inset px-3 text-xs"
          >
            {t("settings.caches.clearRust")}
          </Button>
        </CacheRow>
      )}
      <ConfirmDialog
        open={confirming}
        title={t("settings.caches.confirmTitle")}
        description={t("settings.caches.confirmBody")}
        confirmLabel={t("settings.caches.clear")}
        confirmTestId="cache-clear-confirm"
        onCancel={() => setConfirming(false)}
        onConfirm={() => void clearOutput()}
      />
    </div>
  );
}

function CacheRow({ label, path, bytes, children }: { label: string; path?: string; bytes: number; children?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-divider bg-surface-inset px-3 py-2">
      <div className="min-w-0">
        <p className="text-[13px] text-on-surface">
          {label} <span className="font-mono text-[12px] tabular-nums text-on-surface-variant">{formatBytes(bytes)}</span>
        </p>
        {path && <p className="truncate font-mono text-[11px] text-on-surface-muted" title={path}>{path}</p>}
      </div>
      {children}
    </div>
  );
}

function SecretsEntry() {
  const { t } = useI18n();
  const { onOpenSecrets } = useSettings();
  return onOpenSecrets ? (
    <Button variant="outline" onClick={onOpenSecrets} className="h-8 w-fit rounded-full border-divider bg-surface-inset px-3 text-xs">
      {t("settings.secrets.open")}
    </Button>
  ) : null;
}

export const workspaceSection: SettingsSection = {
  id: "workspace",
  label: "settings.section.workspace",
  icon: FolderCog,
  items: [
    {
      id: "manifest",
      title: "settings.manifest.title",
      description: "settings.manifest.desc",
      keywords: ["settings.manifest.name", "settings.manifest.description", "settings.manifest.defaultLanguage", "settings.manifest.ignore", "settings.manifest.runtimes"],
      rawKeywords: [".kernbook", "ignore", "keychain"],
      control: <ManifestEditor />,
    },
    { id: "default-folder", title: "settings.defaultFolder.title", description: "settings.defaultFolder.desc", layout: "row", control: <DefaultFolder /> },
    { id: "caches", title: "settings.caches.title", description: "settings.caches.desc", keywords: ["settings.caches.output", "settings.caches.rust"], rawKeywords: ["SQLite", "cache"], control: <Caches /> },
    { id: "secrets", title: "settings.secrets.title", description: "settings.secrets.desc", layout: "row", control: <SecretsEntry /> },
  ],
};
