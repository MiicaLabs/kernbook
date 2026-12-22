import { Check, Code2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../../context/transport-context";
import { useI18n, type TranslationKey } from "../../i18n";
import { CODE_FONT_PRESETS, CODE_LANGUAGES, JS_PACKAGE_MANAGERS, sanitizeCodeFontFamily } from "../../lib/preferences";
import type { CodeLanguage } from "../../ports";
import { Input } from "../../primitives/input";
import { Switch } from "../../primitives/switch";
import { codeFontStack } from "../../theme/apply";
import { PRESET_PALETTES, type Palette } from "../../theme/presets";
import { cn } from "../../lib/utils";
import { LanguageGlyph } from "../LanguageGlyph";
import { RadioGroup, RadioGroupCard } from "../../primitives/radio-group";
import { Segmented, useSettings, type SettingsSection } from "./kit";

type Kind = "keyword" | "type" | "function" | "number" | "string" | "comment" | "plain";
const SAMPLE: [string, Kind][][] = [
  [["// Sum of squares", "comment"]],
  [["fn ", "keyword"], ["sum_squares", "function"], ["(n: ", "plain"], ["u32", "type"], [") -> ", "plain"], ["u64", "type"], [" {", "plain"]],
  [["    ", "plain"], ["let ", "keyword"], ["label = ", "plain"], ["\"total\"", "string"], [";", "plain"]],
  [["    (", "plain"], ["1", "number"], ["..=n).", "plain"], ["map", "function"], ["(|i| i * i).sum()", "plain"]],
  [["}", "plain"]],
];
const KIND_COLOR: Record<Kind, keyof Palette> = {
  keyword: "on-primary-container",
  type: "on-terracotta-container",
  function: "on-sky-container",
  number: "on-amber-container",
  string: "on-emerald-container",
  comment: "on-surface-muted",
  plain: "on-surface",
};

/** A cell drawn with the palette of one preset and polarity, whatever the page currently uses. */
function CodePreview({ polarity, palette }: { polarity: "light" | "dark"; palette: Palette }) {
  const { t } = useI18n();
  const { prefs } = useSettings();
  return (
    <figure
      data-testid="code-theme-preview"
      data-polarity={polarity}
      className="flex min-w-0 flex-col gap-1.5"
    >
      <figcaption className="text-[12px] font-medium text-on-surface-variant">{t(`settings.preview.${polarity}`)}</figcaption>
      <pre
        data-testid={`code-preview-body-${polarity}`}
        className="overflow-x-auto rounded-xl border p-3.5 leading-[1.6]"
        style={{
          background: palette["surface-card"],
          borderColor: palette.divider,
          color: palette["on-surface"],
          fontFamily: codeFontStack(prefs.codeFontFamily),
          fontSize: prefs.codeFontSize,
          tabSize: prefs.tabSize,
          whiteSpace: prefs.wordWrap ? "pre-wrap" : "pre",
        }}
      >
        {SAMPLE.map((line, n) => (
          <div key={n} className="flex">
            {prefs.showLineNumbers && (
              <span data-testid="preview-line-number" aria-hidden className="w-6 shrink-0 select-none pr-2 text-right" style={{ color: palette["on-surface-muted"] }}>
                {n + 1}
              </span>
            )}
            <code>
              {line.map(([text, kind], i) => (
                <span key={i} style={{ color: palette[KIND_COLOR[kind]], fontStyle: kind === "comment" ? "italic" : undefined }}>
                  {text}
                </span>
              ))}
            </code>
          </div>
        ))}
      </pre>
    </figure>
  );
}

function Previews() {
  const { prefs } = useSettings();
  const palettes = PRESET_PALETTES[prefs.themePreset];
  return (
    <div className="grid grid-cols-2 gap-3">
      <CodePreview polarity="light" palette={palettes.light} />
      <CodePreview polarity="dark" palette={palettes.dark} />
    </div>
  );
}

function FontFamily() {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  const isPreset = CODE_FONT_PRESETS.some((preset) => preset === prefs.codeFontFamily);
  const [draft, setDraft] = useState(isPreset ? "" : prefs.codeFontFamily);
  return (
    <div className="flex flex-col gap-3">
      <RadioGroup
        aria-label={t("settings.font.title")}
        data-testid="code-font-presets"
        value={isPreset ? prefs.codeFontFamily : null}
        onValueChange={(preset: string) => {
          setDraft("");
          onUpdate({ codeFontFamily: preset });
        }}
        className="grid grid-cols-3 gap-2"
      >
        {CODE_FONT_PRESETS.map((preset) => {
          const active = prefs.codeFontFamily === preset;
          return (
            <RadioGroupCard
              key={preset}
              value={preset}
              data-testid={`code-font-${preset === "system" ? "system" : preset.toLowerCase().replace(/\s+/g, "-")}`}
              className={cn(
                "flex flex-col gap-1.5 rounded-xl border px-3 py-2.5 text-left transition-colors",
                active ? "border-primary bg-primary-container/40" : "border-divider hover:bg-surface-hover",
              )}
            >
              <span aria-hidden className="text-[17px] leading-none text-on-surface" style={{ fontFamily: codeFontStack(preset) }}>
                {"Aa {} 0O1l"}
              </span>
              <span className="flex items-center justify-between gap-2 text-[12px] font-medium text-on-surface-variant">
                {preset === "system" ? t("settings.font.system") : preset}
                {active && <Check aria-hidden className="size-3.5 text-primary" />}
              </span>
            </RadioGroupCard>
          );
        })}
      </RadioGroup>
      <Input
        data-testid="code-font-custom"
        aria-label={t("settings.font.custom")}
        placeholder={t("settings.font.custom")}
        value={draft}
        onChange={(e) => {
          // The sanitized name is what gets saved and put in the font stack; the field keeps what was typed.
          setDraft(e.target.value);
          onUpdate({ codeFontFamily: sanitizeCodeFontFamily(e.target.value) });
        }}
        className="h-9 max-w-xs rounded-xl bg-surface-inset text-[13px] placeholder:text-on-surface-muted"
      />
      <p className="text-[12px] text-on-surface-muted">{t("settings.font.customHint")}</p>
    </div>
  );
}

function Toggle({ field, testId, title }: { field: "showLineNumbers" | "wordWrap" | "autoSave"; testId: string; title: TranslationKey }) {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  return <Switch aria-label={t(title)} data-testid={testId} checked={prefs[field]} onCheckedChange={(checked) => onUpdate({ [field]: checked })} />;
}

function FontSize() {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  return (
    <Segmented
      label={t("settings.fontSize.title")}
      testId="code-font-size"
      value={prefs.codeFontSize}
      onChange={(codeFontSize) => onUpdate({ codeFontSize })}
      options={([13, 14, 15] as const).map((value) => ({ value, label: String(value), testId: `code-font-size-${value}` }))}
    />
  );
}

function TabSize() {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  return (
    <Segmented
      label={t("settings.tabSize.title")}
      testId="tab-size"
      value={prefs.tabSize}
      onChange={(tabSize) => onUpdate({ tabSize })}
      options={([2, 4] as const).map((value) => ({ value, label: String(value), testId: `tab-size-${value}` }))}
    />
  );
}

function CellLanguage() {
  const { t } = useI18n();
  const transport = useTransport();
  const { prefs, onUpdate, workspacePath } = useSettings();
  // The open folder's manifest wins over this setting, so say so instead of looking broken.
  const [folderDefault, setFolderDefault] = useState<CodeLanguage | null>(null);
  useEffect(() => {
    if (!workspacePath) return;
    transport.readWorkspaceManifest().then((read) => setFolderDefault(read?.manifest?.workspace.default_language ?? null), () => {});
  }, [transport, workspacePath]);
  return (
    <div className="flex flex-col gap-1.5">
      <Segmented
        label={t("settings.cellLanguage.title")}
        testId="default-cell-language"
        value={prefs.defaultCellLanguage}
        onChange={(defaultCellLanguage) => onUpdate({ defaultCellLanguage })}
        options={CODE_LANGUAGES.map((value) => ({
          value,
          label: t(`lang.${value}`),
          testId: `default-cell-language-${value}`,
          icon: <LanguageGlyph language={value} size={13} />,
        }))}
      />
      {folderDefault && (
        <p data-testid="cell-language-override" className="text-[12px] text-on-surface-muted">
          {t("settings.cellLanguage.overridden", { language: t(`lang.${folderDefault}`) })}
        </p>
      )}
    </div>
  );
}

function MarkdownMode() {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  return (
    <Segmented
      label={t("settings.markdownMode.title")}
      testId="default-markdown-mode"
      value={prefs.defaultMarkdownMode}
      onChange={(defaultMarkdownMode) => onUpdate({ defaultMarkdownMode })}
      options={[
        { value: "rich", label: t("settings.markdownMode.rich"), testId: "default-markdown-mode-rich" },
        { value: "raw", label: t("settings.markdownMode.raw"), testId: "default-markdown-mode-raw" },
      ]}
    />
  );
}

function Prewarm() {
  const { t } = useI18n();
  const transport = useTransport();
  const { onUpdate } = useSettings();
  // On until the host says otherwise, which is its default.
  const [prewarm, setPrewarm] = useState(true);
  useEffect(() => {
    transport.getPoolState().then((pool) => setPrewarm(pool.prewarm_enabled), () => {});
  }, [transport]);
  const change = (enabled: boolean) => {
    setPrewarm(enabled);
    transport.setPrewarmPreference(enabled).then(
      () => onUpdate({ prewarmRustKernel: enabled }),
      (err) => {
        setPrewarm(!enabled);
        toast.error(t("settings.prewarm.saveError", { error: String(err) }));
      },
    );
  };
  return (
    <Switch aria-label={t("settings.prewarm.title")} data-testid="prewarm-toggle" checked={prewarm} onCheckedChange={change} />
  );
}

function JsPackageManagerSetting() {
  const { t } = useI18n();
  const { prefs, onUpdate } = useSettings();
  return (
    <Segmented
      label={t("settings.jsManager.title")}
      testId="js-package-manager"
      value={prefs.jsPackageManager}
      onChange={(jsPackageManager) => onUpdate({ jsPackageManager })}
      options={JS_PACKAGE_MANAGERS.map((manager) => ({
        value: manager,
        label: manager,
        testId: `js-package-manager-${manager}`,
      }))}
    />
  );
}

export const editorSection: SettingsSection = {
  id: "editor",
  label: "settings.section.editor",
  icon: Code2,
  items: [
    { id: "preview", title: "settings.preview.title", description: "settings.preview.desc", control: <Previews /> },
    { id: "font", title: "settings.font.title", description: "settings.font.desc", keywords: ["settings.font.system"], rawKeywords: ["JetBrains Mono", "Fira Code", "SF Mono"], control: <FontFamily /> },
    { id: "font-size", title: "settings.fontSize.title", description: "settings.fontSize.desc", layout: "row", control: <FontSize /> },
    { id: "line-numbers", title: "settings.lineNumbers.title", description: "settings.lineNumbers.desc", layout: "row", control: <Toggle field="showLineNumbers" testId="toggle-line-numbers" title="settings.lineNumbers.title" /> },
    { id: "auto-save", title: "settings.autoSave.title", description: "settings.autoSave.desc", layout: "row", control: <Toggle field="autoSave" testId="toggle-auto-save" title="settings.autoSave.title" /> },
    { id: "word-wrap", title: "settings.wordWrap.title", description: "settings.wordWrap.desc", layout: "row", control: <Toggle field="wordWrap" testId="toggle-word-wrap" title="settings.wordWrap.title" /> },
    { id: "tab-size", title: "settings.tabSize.title", description: "settings.tabSize.desc", layout: "row", control: <TabSize /> },
    { id: "cell-language", title: "settings.cellLanguage.title", description: "settings.cellLanguage.desc", keywords: CODE_LANGUAGES.map((l) => `lang.${l}` as const), control: <CellLanguage /> },
    { id: "markdown-mode", title: "settings.markdownMode.title", description: "settings.markdownMode.desc", layout: "row", keywords: ["settings.markdownMode.rich", "settings.markdownMode.raw"], control: <MarkdownMode /> },
    { id: "js-manager", title: "settings.jsManager.title", description: "settings.jsManager.desc", layout: "row", rawKeywords: ["pnpm", "npm", "bun", "deno", "packages"], control: <JsPackageManagerSetting /> },
    { id: "prewarm", title: "settings.prewarm.title", description: "settings.prewarm.desc", layout: "row", control: <Prewarm /> },
  ],
};
