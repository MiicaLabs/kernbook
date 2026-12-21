import { Check, ChevronRight, Lock, Pencil, Plus, RotateCw, X } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../i18n";
import {
  DEPENDENCY_LANGUAGES,
  dependencyKey,
  dependencyName,
  ecosystemOf,
  statusOf,
  versionLabel,
} from "../lib/dependencies";
import type {
  Dependency,
  DependencyLanguage,
  EcosystemStatus,
  JsPackageManager,
  PackageEcosystem,
} from "../ports";
import { Badge } from "../primitives/badge";
import { Button } from "../primitives/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../primitives/collapsible";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../primitives/field";
import { Input } from "../primitives/input";
import { Popover, PopoverContent, PopoverTrigger } from "../primitives/popover";
import { Spinner } from "../primitives/spinner";
import { Switch } from "../primitives/switch";
import { ToggleGroup, ToggleGroupItem } from "../primitives/toggle-group";
import { LanguageGlyph } from "./LanguageGlyph";

const ECOSYSTEMS: PackageEcosystem[] = ["rust", "python", "js", "go"];

export interface PackagesPanelProps {
  trusted: boolean;
  dependencies: Dependency[];
  statuses: EcosystemStatus[];
  manager: JsPackageManager;
  /** Language the form starts on: the one of the cell being edited. */
  defaultLanguage: DependencyLanguage;
  /** Adds `dependency`, or replaces `replacing` when an entry was edited. */
  onSave: (dependency: Dependency, replacing?: Dependency) => void;
  onRemove: (dependency: Dependency) => void;
  onRetry: (ecosystem: PackageEcosystem) => void;
}

const splitList = (text: string) =>
  text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

/** A dependency as the form fields describe it. Defaults stay off the object, so the saved list stays short. */
function draftToDependency(language: DependencyLanguage, draft: Draft): Dependency {
  const dep: Dependency = { language, name: draft.name.trim(), version: draft.version.trim() };
  if (language === "rust") {
    const features = splitList(draft.features);
    if (features.length > 0) dep.features = features;
    if (!draft.defaultFeatures) dep.defaultFeatures = false;
  }
  if (language === "python") {
    const extras = splitList(draft.extras);
    if (extras.length > 0) dep.extras = extras;
  }
  if ((language === "js" || language === "ts") && draft.registry.trim() !== "") dep.registry = draft.registry.trim();
  return dep;
}

interface Draft {
  name: string;
  version: string;
  features: string;
  defaultFeatures: boolean;
  extras: string;
  registry: string;
}

const draftOf = (dep?: Dependency): Draft => ({
  name: dep ? dependencyName(dep) : "",
  version: dep?.version ?? "",
  features: dep?.features?.join(", ") ?? "",
  defaultFeatures: dep?.defaultFeatures ?? true,
  extras: dep?.extras?.join(", ") ?? "",
  registry: dep?.registry ?? "",
});

/** The form of the popover: one dependency, added or edited. */
function PackageForm({
  initial,
  defaultLanguage,
  onSubmit,
}: {
  initial?: Dependency;
  defaultLanguage: DependencyLanguage;
  onSubmit: (dependency: Dependency) => void;
}) {
  const { t } = useI18n();
  const [language, setLanguage] = useState<DependencyLanguage>(initial?.language ?? defaultLanguage);
  const [draft, setDraft] = useState<Draft>(() => draftOf(initial));
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  return (
    <form
      data-testid="package-form"
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (draft.name.trim() === "") return;
        onSubmit(draftToDependency(language, draft));
      }}
    >
      <p className="text-[13px] font-medium text-on-surface">
        {initial ? t("packages.formTitleEdit") : t("packages.formTitleAdd")}
      </p>
      <FieldGroup className="gap-3">
        <Field>
          <FieldLabel>{t("packages.language")}</FieldLabel>
          <ToggleGroup
            aria-label={t("packages.language")}
            data-testid="package-language"
            spacing={0.5}
            value={[language]}
            className="flex-wrap"
            onValueChange={([next]) => {
              const chosen = DEPENDENCY_LANGUAGES.find((l) => l === next);
              if (chosen) setLanguage(chosen);
            }}
          >
            {DEPENDENCY_LANGUAGES.map((l) => (
              <ToggleGroupItem
                key={l}
                value={l}
                size="sm"
                variant="outline"
                data-testid={`package-language-${l}`}
                className="gap-1.5 px-2 text-[12px]"
              >
                <LanguageGlyph language={l} size={12} />
                {t(`lang.${l}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
        <Field>
          <FieldLabel htmlFor="package-name">{t("packages.name")}</FieldLabel>
          <Input
            id="package-name"
            autoFocus
            required
            value={draft.name}
            placeholder={t(`packages.name.${language}`)}
            onChange={(e) => set("name", e.target.value)}
            className="font-mono text-[13px]"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="package-version">{t("packages.version")}</FieldLabel>
          <Input
            id="package-version"
            value={draft.version}
            onChange={(e) => set("version", e.target.value)}
            className="font-mono text-[13px]"
          />
          <FieldDescription>{t("packages.versionHint")}</FieldDescription>
        </Field>
        {language === "rust" && (
          <>
            <Field>
              <FieldLabel htmlFor="package-features">{t("packages.features")}</FieldLabel>
              <Input
                id="package-features"
                value={draft.features}
                onChange={(e) => set("features", e.target.value)}
                className="font-mono text-[13px]"
              />
              <FieldDescription>{t("packages.featuresHint")}</FieldDescription>
            </Field>
            <Field orientation="horizontal">
              <FieldLabel htmlFor="package-default-features">{t("packages.defaultFeatures")}</FieldLabel>
              <Switch
                id="package-default-features"
                checked={draft.defaultFeatures}
                onCheckedChange={(on) => set("defaultFeatures", on)}
              />
            </Field>
          </>
        )}
        {language === "python" && (
          <Field>
            <FieldLabel htmlFor="package-extras">{t("packages.extras")}</FieldLabel>
            <Input
              id="package-extras"
              value={draft.extras}
              onChange={(e) => set("extras", e.target.value)}
              className="font-mono text-[13px]"
            />
            <FieldDescription>{t("packages.extrasHint")}</FieldDescription>
          </Field>
        )}
        {(language === "js" || language === "ts") && (
          <Field>
            <FieldLabel htmlFor="package-registry">{t("packages.registry")}</FieldLabel>
            <Input
              id="package-registry"
              type="url"
              value={draft.registry}
              onChange={(e) => set("registry", e.target.value)}
              className="font-mono text-[13px]"
            />
            <FieldDescription>{t("packages.registryHint")}</FieldDescription>
          </Field>
        )}
      </FieldGroup>
      <Button type="submit" size="sm" disabled={draft.name.trim() === ""} data-testid="package-submit">
        {initial ? t("packages.save") : t("packages.addSubmit")}
      </Button>
    </form>
  );
}

/** Opens the form in a popover and closes it once the dependency is handed over. */
function FormPopover({
  trigger,
  children,
  initial,
  defaultLanguage,
  onSubmit,
}: {
  trigger: React.ReactElement;
  /** What the trigger button shows. */
  children: React.ReactNode;
  initial?: Dependency;
  defaultLanguage: DependencyLanguage;
  onSubmit: (dependency: Dependency) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger}>{children}</PopoverTrigger>
      <PopoverContent align="end" className="w-80 gap-3 p-3">
        <PackageForm
          initial={initial}
          defaultLanguage={defaultLanguage}
          onSubmit={(dep) => {
            setOpen(false);
            onSubmit(dep);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function StatusBadge({ ecosystem, status }: { ecosystem: PackageEcosystem; status: EcosystemStatus }) {
  const { t } = useI18n();
  if (ecosystem === "rust") {
    return (
      <span data-testid="package-status-rust" className="text-[11px] text-on-surface-muted">
        {t("packages.rustBuilt")}
      </span>
    );
  }
  const testId = `package-status-${ecosystem}`;
  if (status.state === "installing") {
    return (
      <Badge variant="outline" data-testid={testId} data-state="installing" className="gap-1 text-on-surface-variant">
        <Spinner className="size-3" aria-hidden />
        {t("packages.state.installing")}
      </Badge>
    );
  }
  if (status.state === "ready") {
    return (
      <Badge variant="outline" data-testid={testId} data-state="ready" className="gap-1 text-emerald">
        <Check className="size-3" aria-hidden />
        {t("packages.state.ready")}
      </Badge>
    );
  }
  if (status.state === "error") {
    return (
      <Badge variant="destructive" data-testid={testId} data-state="error">
        {t("packages.state.error")}
      </Badge>
    );
  }
  return (
    <span data-testid={testId} data-state="idle" className="text-[11px] text-on-surface-muted">
      {t("packages.state.idle")}
    </span>
  );
}

/** The error of a failed install, its installer log and the Retry button. */
function FailureDetails({
  ecosystem,
  status,
  onRetry,
}: {
  ecosystem: PackageEcosystem;
  status: EcosystemStatus;
  onRetry: (ecosystem: PackageEcosystem) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div data-testid={`package-failure-${ecosystem}`} className="flex flex-col gap-1.5 rounded-lg bg-destructive/10 p-2">
      <p className="break-words text-[12px] text-destructive">{status.message}</p>
      <div className="flex items-center justify-between gap-2">
        <Collapsible open={open} onOpenChange={setOpen} className="min-w-0 flex-1">
          <CollapsibleTrigger
            render={<Button variant="ghost" size="xs" className="gap-1 px-1 text-on-surface-variant" />}
            data-testid={`package-log-toggle-${ecosystem}`}
          >
            <ChevronRight className={open ? "rotate-90" : ""} aria-hidden />
            {open ? t("packages.hideLog") : t("packages.showLog")}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre
              data-testid={`package-log-${ecosystem}`}
              className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-surface-inset p-2 font-mono text-[11px] text-on-surface-variant"
            >
              {status.log.length > 0 ? status.log.join("\n") : t("packages.noLog")}
            </pre>
          </CollapsibleContent>
        </Collapsible>
        <Button
          variant="outline"
          size="xs"
          onClick={() => onRetry(ecosystem)}
          data-testid={`package-retry-${ecosystem}`}
          className="shrink-0 gap-1"
        >
          <RotateCw aria-hidden />
          {t("packages.retry")}
        </Button>
      </div>
    </div>
  );
}

function PackageRow({
  dependency,
  trusted,
  defaultLanguage,
  onSave,
  onRemove,
}: {
  dependency: Dependency;
  trusted: boolean;
  defaultLanguage: DependencyLanguage;
  onSave: PackagesPanelProps["onSave"];
  onRemove: PackagesPanelProps["onRemove"];
}) {
  const { t } = useI18n();
  const name = dependencyName(dependency);
  const detail = [
    ...(dependency.features ?? []),
    ...(dependency.extras ?? []).map((extra) => `[${extra}]`),
    ...(dependency.defaultFeatures === false ? ["no-default"] : []),
  ];
  return (
    <li
      data-testid={`package-row-${dependencyKey(dependency)}`}
      className="flex flex-col gap-1 rounded-[10px] border border-divider bg-surface-card px-3 py-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[13px] font-medium text-on-surface" title={name}>
          {name}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <span className="font-mono text-[11px] tabular-nums text-on-surface-variant">{versionLabel(dependency)}</span>
          <FormPopover
            trigger={
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={!trusted}
                aria-label={t("packages.edit", { name })}
                className="text-on-surface-muted hover:text-primary"
              />
            }
            initial={dependency}
            defaultLanguage={defaultLanguage}
            onSubmit={(next) => onSave(next, dependency)}
          >
            <Pencil aria-hidden />
          </FormPopover>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => onRemove(dependency)}
            aria-label={t("packages.remove", { name })}
            className="text-on-surface-muted hover:text-primary"
          >
            <X aria-hidden />
          </Button>
        </div>
      </div>
      {(detail.length > 0 || dependency.language === "ts" || dependency.registry) && (
        <div className="flex flex-wrap gap-1.5">
          {dependency.language === "ts" && (
            <Badge variant="outline" className="h-auto border-divider bg-surface-inset font-mono text-[11px] font-normal">
              {t("lang.ts")}
            </Badge>
          )}
          {detail.map((item) => (
            <Badge
              key={item}
              variant="outline"
              className="h-auto border-divider bg-surface-inset font-mono text-[11px] font-normal text-on-surface-variant"
            >
              {item}
            </Badge>
          ))}
        </div>
      )}
    </li>
  );
}

export function PackagesPanel({
  trusted,
  dependencies,
  statuses,
  manager,
  defaultLanguage,
  onSave,
  onRemove,
  onRetry,
}: PackagesPanelProps) {
  const { t } = useI18n();
  const groups = ECOSYSTEMS.map((ecosystem) => ({
    ecosystem,
    deps: dependencies.filter((d) => ecosystemOf(d.language) === ecosystem),
  })).filter((group) => group.deps.length > 0);
  return (
    <div data-testid="packages-panel" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <Badge variant="outline" className="h-auto border-divider font-mono text-[11px] font-normal text-on-surface-variant">
          {t("packages.installedWith", { manager })}
        </Badge>
        {trusted ? (
          <FormPopover
            trigger={<Button variant="outline" size="sm" data-testid="package-add" className="gap-1.5 rounded-full" />}
            defaultLanguage={defaultLanguage}
            onSubmit={(dep) => onSave(dep)}
          >
            <Plus aria-hidden />
            {t("packages.add")}
          </FormPopover>
        ) : (
          <Button variant="outline" size="sm" disabled data-testid="package-add" className="gap-1.5 rounded-full">
            <Lock aria-hidden />
            {t("packages.add")}
          </Button>
        )}
      </div>

      {!trusted && (
        <p data-testid="packages-restricted" className="text-[12px] text-on-surface-muted">
          {dependencies.length > 0 ? t("packages.restrictedPaused") : t("packages.restricted")}
        </p>
      )}

      {groups.length === 0 && trusted && <p className="text-[13px] text-on-surface-muted">{t("packages.empty")}</p>}

      {groups.map(({ ecosystem, deps }) => {
        const status = statusOf(statuses, ecosystem);
        return (
          <section key={ecosystem} data-testid={`package-group-${ecosystem}`} className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 px-1">
              <h3 className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">
                <LanguageGlyph language={ecosystem === "js" ? "ts" : ecosystem} size={12} />
                {ecosystem === "js" ? `${t("lang.ts")} / ${t("lang.js")}` : t(`lang.${ecosystem}`)}
              </h3>
              <StatusBadge ecosystem={ecosystem} status={status} />
            </div>
            {status.state === "error" && <FailureDetails ecosystem={ecosystem} status={status} onRetry={onRetry} />}
            <ul className="flex flex-col gap-1.5">
              {deps.map((dep) => (
                <PackageRow
                  key={dependencyKey(dep)}
                  dependency={dep}
                  trusted={trusted}
                  defaultLanguage={defaultLanguage}
                  onSave={onSave}
                  onRemove={onRemove}
                />
              ))}
            </ul>
          </section>
        );
      })}

      {groups.some((g) => g.ecosystem !== "rust") && (
        <p className="text-[11px] text-on-surface-muted">{t("packages.restartHint")}</p>
      )}
    </div>
  );
}
