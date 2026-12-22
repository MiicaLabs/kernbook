import { useI18n } from "../../../i18n";
import { emptyManifest, MANIFEST_LANGUAGES } from "../../../lib/manifest-filter";
import type { ManifestDiagnostic, ManifestLanguage } from "../../../ports";
import { Button } from "../../../kit";
import { Input } from "../../../primitives/input";
import { Textarea } from "../../../primitives/textarea";
import { LanguageGlyph } from "../../LanguageGlyph";
import { Field, Segmented, useSettings } from "../kit";
import { useManifestDraft } from "./use-manifest-draft";

const INPUT = "h-9 rounded-xl bg-surface-inset type-body";

const LANGUAGE_LABEL = { rust: "lang.rust", python: "lang.python", sql: "lang.sql", ts: "lang.ts", js: "lang.js", go: "lang.go" } as const;

const blankToNull = (text: string) => (text.trim() === "" ? null : text.trim());

/** The messages for one field of the manifest, and for everything under it (`workspace.ignore_paths` belongs to `workspace`). */
function Issues({ diagnostics, field }: { diagnostics: ManifestDiagnostic[]; field: string | null }) {
  const { t } = useI18n();
  const own = diagnostics.filter((d) => (field === null ? d.field === null : d.field === field));
  return (
    <>
      {own.map((d, i) => (
        <p key={i} role="alert" data-testid="manifest-diagnostic" className="type-label text-on-error-container">
          {d.level === "error" ? t("settings.manifest.error") : t("settings.manifest.warning")}: {d.message}
        </p>
      ))}
    </>
  );
}

/** Edits the workspace's `.kernbook` manifest: name, description, default language and ignored paths. */
export function ManifestEditor() {
  const { t } = useI18n();
  const { workspacePath } = useSettings();
  const { loaded, draft, setDraft, ignoreText, setIgnoreText, diagnostics, saving, edit, save } = useManifestDraft(workspacePath);

  if (!workspacePath) return <p className="type-body text-on-surface-muted">{t("settings.manifest.noWorkspace")}</p>;
  if (!loaded) return null;

  if (!draft) {
    return (
      <div className="flex flex-col gap-2">
        {diagnostics.length > 0 ? (
          <>
            <p className="type-label text-on-surface-variant">{t("settings.manifest.readIssues")}</p>
            <Issues diagnostics={diagnostics} field={null} />
          </>
        ) : (
          <p className="type-label text-on-surface-variant">{t("settings.manifest.none")}</p>
        )}
        <Button
          variant="surface"
          data-testid="manifest-create"
          onClick={() => setDraft(emptyManifest())}
          size="pill" className="w-fit shrink-0"
        >
          {t("settings.manifest.create")}
        </Button>
      </div>
    );
  }

  const invalid = (field: string) => diagnostics.some((d) => d.field === field && d.level === "error") || undefined;
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-divider bg-surface-inset/50 p-4" data-testid="manifest-editor">
      <Field label={t("settings.manifest.name")}>
        <Input
          data-testid="manifest-name"
          aria-invalid={invalid("workspace.name")}
          value={draft.workspace.name ?? ""}
          onChange={(e) => edit({ name: blankToNull(e.target.value) })}
          className={INPUT}
        />
        <Issues diagnostics={diagnostics} field="workspace.name" />
      </Field>
      <Field label={t("settings.manifest.description")}>
        <Input
          data-testid="manifest-description"
          aria-invalid={invalid("workspace.description")}
          value={draft.workspace.description ?? ""}
          onChange={(e) => edit({ description: blankToNull(e.target.value) })}
          className={INPUT}
        />
        <Issues diagnostics={diagnostics} field="workspace.description" />
      </Field>
      <Field as="div" label={t("settings.manifest.defaultLanguage")}>
        <Segmented
          label={t("settings.manifest.defaultLanguage")}
          testId="manifest-default-language"
          value={draft.workspace.default_language ?? ""}
          onChange={(value) => edit({ default_language: value === "" ? null : (value as ManifestLanguage) })}
          options={[
            { value: "", label: t("settings.manifest.noDefault") },
            ...MANIFEST_LANGUAGES.map((l) => ({ value: l as string, label: t(LANGUAGE_LABEL[l]), icon: <LanguageGlyph language={l} size={13} /> })),
          ]}
        />
        <Issues diagnostics={diagnostics} field="workspace.default_language" />
      </Field>
      <Field label={t("settings.manifest.ignore")}>
        <Textarea
          data-testid="manifest-ignore"
          aria-invalid={invalid("workspace.ignore_paths")}
          value={ignoreText}
          onChange={(e) => setIgnoreText(e.target.value)}
          className="min-h-20 rounded-xl bg-surface-inset font-mono type-label"
        />
        <Issues diagnostics={diagnostics} field="workspace.ignore_paths" />
      </Field>
      {/* Anything the file reports that no field above shows (the whole file, sync settings, unknown keys). */}
      {diagnostics
        .filter((d) => !d.field || !/^workspace\.(name|description|default_language|ignore_paths)$/.test(d.field))
        .map((d, i) => (
          <p key={i} role="alert" data-testid="manifest-diagnostic" className="type-label text-on-error-container">
            {d.level === "error" ? t("settings.manifest.error") : t("settings.manifest.warning")}
            {d.field ? ` (${d.field})` : ""}: {d.message}
          </p>
        ))}
      <Button
        data-testid="manifest-save"
        disabled={saving}
        onClick={() => void save()}
        size="pill"
        className="w-fit"
      >
        {t("settings.manifest.save")}
      </Button>
    </div>
  );
}
