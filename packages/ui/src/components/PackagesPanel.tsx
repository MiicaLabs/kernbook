import { AlertCircle, Check, ChevronDown, ChevronRight, CornerDownLeft, Lock, Pencil, RotateCw, X } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../i18n";
import {
  DEPENDENCY_LANGUAGES,
  dependencyKey,
  dependencyName,
  ecosystemOf,
  parseSpec,
  specText,
  statusOf,
} from "../lib/dependencies";
import { cn } from "../lib/utils";
import type {
  Dependency,
  DependencyLanguage,
  EcosystemStatus,
  JsPackageManager,
  PackageEcosystem,
} from "../ports";
import { Button } from "../primitives/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../primitives/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../primitives/dropdown-menu";
import { Input } from "../primitives/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "../primitives/input-group";
import { Spinner } from "../primitives/spinner";
import { Switch } from "../primitives/switch";
import { LanguageGlyph } from "./LanguageGlyph";

const ECOSYSTEMS: PackageEcosystem[] = ["rust", "python", "js", "go"];

export interface PackagesPanelProps {
  trusted: boolean;
  dependencies: Dependency[];
  statuses: EcosystemStatus[];
  /** Installs the JavaScript and TypeScript packages; named next to their group only. */
  manager: JsPackageManager;
  /** Language the add field starts on: the one of the cell being edited. */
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

/** Languages whose packages take more than a name and a version. */
const hasOptions = (language: DependencyLanguage) => language !== "go";

interface Options {
  features: string;
  defaultFeatures: boolean;
  extras: string;
  registry: string;
}

const optionsOf = (dep?: Dependency): Options => ({
  features: dep?.features?.join(", ") ?? "",
  defaultFeatures: dep?.defaultFeatures ?? true,
  extras: dep?.extras?.join(", ") ?? "",
  registry: dep?.registry ?? "",
});

/** The dependency the field and options describe. Defaults stay off the object, so the saved list stays short. */
function toDependency(language: DependencyLanguage, text: string, options: Options): Dependency {
  const { name, version } = parseSpec(language, text);
  const dep: Dependency = { language, name, version };
  if (language === "rust") {
    const features = splitList(options.features);
    if (features.length > 0) dep.features = features;
    if (!options.defaultFeatures) dep.defaultFeatures = false;
  }
  if (language === "python") {
    const extras = splitList(options.extras);
    if (extras.length > 0) dep.extras = extras;
  }
  if ((language === "js" || language === "ts") && options.registry.trim() !== "") dep.registry = options.registry.trim();
  return dep;
}

const OPTION_INPUT = "h-7 rounded-md bg-surface-inset px-2 font-mono text-[12px]";

/** One option: a plain label, the tool's own term in small type, an input, and one line saying what it does. */
function OptionField({
  id,
  label,
  term,
  help,
  value,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  term: string;
  help: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline gap-1.5">
        <label htmlFor={id} className="text-[12px] font-medium text-on-surface">
          {label}
        </label>
        <span aria-hidden className="font-mono text-[10.5px] text-on-surface-muted">
          {term}
        </span>
      </div>
      <Input id={id} value={value} placeholder={placeholder} aria-describedby={`${id}-help`} onChange={(e) => onChange(e.target.value)} className={OPTION_INPUT} />
      <p id={`${id}-help`} className="text-[11px] leading-snug text-on-surface-muted">
        {help}
      </p>
    </div>
  );
}

function OptionFields({
  language,
  options,
  onChange,
}: {
  language: DependencyLanguage;
  options: Options;
  onChange: (next: Options) => void;
}) {
  const { t } = useI18n();
  const set = <K extends keyof Options>(key: K, value: Options[K]) => onChange({ ...options, [key]: value });
  return (
    <div className="flex flex-col gap-3 pt-2">
      {language === "rust" && (
        <>
          <OptionField
            id="package-features"
            label={t("packages.features")}
            term="features"
            help={t("packages.featuresHelp")}
            value={options.features}
            placeholder="derive"
            onChange={(v) => set("features", v)}
          />
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-baseline gap-1.5">
                <label htmlFor="package-default-features" className="text-[12px] font-medium text-on-surface">
                  {t("packages.defaultFeatures")}
                </label>
                <span aria-hidden className="font-mono text-[10.5px] text-on-surface-muted">
                  default-features
                </span>
              </span>
              <Switch
                id="package-default-features"
                size="sm"
                aria-describedby="package-default-features-help"
                checked={options.defaultFeatures}
                onCheckedChange={(on) => set("defaultFeatures", on)}
              />
            </div>
            <p id="package-default-features-help" className="text-[11px] leading-snug text-on-surface-muted">
              {t("packages.defaultFeaturesHelp")}
            </p>
          </div>
        </>
      )}
      {language === "python" && (
        <OptionField
          id="package-extras"
          label={t("packages.extras")}
          term="extras"
          help={t("packages.extrasHelp")}
          value={options.extras}
          placeholder="socks"
          onChange={(v) => set("extras", v)}
        />
      )}
      {(language === "js" || language === "ts") && (
        <OptionField
          id="package-registry"
          label={t("packages.registry")}
          term="registry"
          help={t("packages.registryHelp")}
          value={options.registry}
          placeholder="https://npm.example.com"
          onChange={(v) => set("registry", v)}
        />
      )}
    </div>
  );
}

/** What the field and options add up to, in words: shown once an option is set, so its effect is visible before Enter. */
function InstallPreview({ language, text, options }: { language: DependencyLanguage; text: string; options: Options }) {
  const { t } = useI18n();
  if (text.trim() === "") return null;
  const dep = toDependency(language, text, options);
  const parts: string[] = [];
  if (dep.language === "python" && dep.extras?.length) {
    // pip's own spelling reads naturally: requests[socks]>=2.
    const spec = specText({ ...dep, extras: undefined });
    const at = spec.indexOf(dep.name) + dep.name.length;
    parts.push(`${spec.slice(0, at)}[${dep.extras.join(",")}]${spec.slice(at)}`);
  } else {
    parts.push(specText(dep));
  }
  if (dep.features?.length) parts.push(t("packages.preview.with", { list: dep.features.join(", ") }));
  if (dep.defaultFeatures === false) parts.push(t("packages.preview.noDefaults"));
  if (dep.registry) {
    let host = dep.registry;
    try {
      host = new URL(dep.registry).host || dep.registry;
    } catch {
      // Not a URL yet: show what was typed.
    }
    parts.push(t("packages.preview.from", { host }));
  }
  const optionSet = !!dep.extras?.length || !!dep.features?.length || dep.defaultFeatures === false || !!dep.registry;
  if (!optionSet) return null;
  return (
    <p data-testid="package-preview" className="rounded-md bg-surface-inset px-2 py-1.5 text-[11px] text-on-surface-variant">
      {t("packages.preview.label")} <span className="font-mono text-on-surface">{parts.join(" ")}</span>
    </p>
  );
}

/**
 * The add field: a language picker, then `name@version` and Enter. The options of the language fold below it.
 * With `initial` it edits that entry instead, and offers Cancel.
 */
function PackageEditor({
  initial,
  defaultLanguage,
  disabled = false,
  onSubmit,
  onCancel,
}: {
  initial?: Dependency;
  defaultLanguage: DependencyLanguage;
  disabled?: boolean;
  onSubmit: (dependency: Dependency) => void;
  onCancel?: () => void;
}) {
  const { t } = useI18n();
  // Follows the cell being edited until the user picks a language; a picked one stays for the next package.
  const [picked, setPicked] = useState<DependencyLanguage | null>(initial?.language ?? null);
  const language = picked ?? defaultLanguage;
  const [text, setText] = useState(initial ? specText(initial) : "");
  const [options, setOptions] = useState<Options>(() => optionsOf(initial));
  const [showOptions, setShowOptions] = useState(
    !!initial && (!!initial.features?.length || !!initial.extras?.length || !!initial.registry || initial.defaultFeatures === false),
  );
  const empty = parseSpec(language, text).name === "";
  const submit = () => {
    if (empty || disabled) return;
    onSubmit(toDependency(language, text, options));
    if (!initial) {
      setText("");
      setOptions(optionsOf());
      setShowOptions(false);
    }
  };
  return (
    <form
      data-testid={initial ? "package-edit-form" : "package-form"}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex flex-col"
    >
      <InputGroup className={cn("h-8 rounded-[10px] border-divider bg-surface-card", disabled && "opacity-60")}>
        <InputGroupAddon align="inline-start" className="pl-1">
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={disabled}
              render={
                <InputGroupButton
                  size="xs"
                  data-testid="package-language"
                  aria-label={t("packages.languageOf", { language: t(`lang.${language}`) })}
                  className="h-6 gap-1 px-1.5 text-on-surface"
                />
              }
            >
              <LanguageGlyph language={language} size={14} />
              <ChevronDown aria-hidden className="size-3 text-on-surface-muted" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-40">
              <DropdownMenuRadioGroup
                value={language}
                onValueChange={(next) => {
                  const chosen = DEPENDENCY_LANGUAGES.find((l) => l === next);
                  if (chosen) setPicked(chosen);
                }}
              >
                {DEPENDENCY_LANGUAGES.map((l) => (
                  <DropdownMenuRadioItem key={l} value={l} closeOnClick data-testid={`package-language-${l}`} className="gap-2 text-[13px]">
                    <LanguageGlyph language={l} size={14} />
                    {t(`lang.${l}`)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </InputGroupAddon>
        <InputGroupInput
          data-testid="package-input"
          aria-label={t("packages.inputLabel")}
          placeholder={t(`packages.placeholder.${language}`)}
          autoFocus={!!initial}
          disabled={disabled}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onCancel?.()}
          className="font-mono text-[12px] placeholder:font-sans"
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            type="submit"
            size="icon-xs"
            // `aria-disabled`, not `disabled`: a disabled child would fade the whole input group.
            aria-disabled={empty || disabled}
            data-testid="package-submit"
            className="aria-disabled:pointer-events-none aria-disabled:opacity-40"
            aria-label={initial ? t("packages.save") : t("packages.add")}
          >
            {initial ? <Check aria-hidden /> : <CornerDownLeft aria-hidden />}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>

      <div className="flex items-center justify-between gap-2">
        {hasOptions(language) && !disabled ? (
          <Collapsible open={showOptions} onOpenChange={setShowOptions} className="min-w-0 flex-1">
            <CollapsibleTrigger
              data-testid="package-options-toggle"
              render={<Button variant="ghost" size="xs" className="-ml-1 mt-1 h-6 gap-1 px-1 text-[11px] font-normal text-on-surface-muted" />}
            >
              <ChevronRight aria-hidden className={cn("size-3 transition-transform", showOptions && "rotate-90")} />
              {t("packages.options")}
            </CollapsibleTrigger>
            <CollapsibleContent className="flex flex-col gap-3">
              <OptionFields language={language} options={options} onChange={setOptions} />
              <InstallPreview language={language} text={text} options={options} />
            </CollapsibleContent>
          </Collapsible>
        ) : (
          <span />
        )}
        {onCancel && (
          <Button type="button" variant="ghost" size="xs" onClick={onCancel} className="mt-1 h-6 self-start text-[11px] text-on-surface-variant">
            {t("common.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}

/** How an ecosystem's install stands, said quietly: nothing while idle, a spinner, a check or an alert. */
function InstallStatus({ ecosystem, status }: { ecosystem: PackageEcosystem; status: EcosystemStatus }) {
  const { t } = useI18n();
  const testId = `package-status-${ecosystem}`;
  // Rust crates are built by the kernel when a cell runs: there is no install to report.
  if (ecosystem === "rust" || status.state === "idle") return <span data-testid={testId} data-state="idle" />;
  const look = {
    installing: { icon: <Spinner className="size-3" aria-hidden />, tone: "text-on-surface-variant" },
    ready: { icon: <Check className="size-3" aria-hidden />, tone: "text-emerald" },
    error: { icon: <AlertCircle className="size-3" aria-hidden />, tone: "text-error" },
  }[status.state];
  return (
    <span data-testid={testId} data-state={status.state} className={cn("inline-flex items-center gap-1 whitespace-nowrap text-[11px]", look.tone)}>
      {look.icon}
      {t(`packages.state.${status.state}`)}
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
    <div data-testid={`package-failure-${ecosystem}`} className="flex flex-col gap-1.5 rounded-[10px] bg-error-container/50 px-2.5 py-2">
      <p className="break-words text-[12px] text-on-error-container">{status.message}</p>
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="-ml-1 flex flex-wrap items-center gap-x-1">
          <Button
            variant="ghost"
            size="xs"
            onClick={() => onRetry(ecosystem)}
            data-testid={`package-retry-${ecosystem}`}
            className="h-6 gap-1 px-1.5 text-[11px] font-medium text-on-error-container"
          >
            <RotateCw aria-hidden className="size-3" />
            {t("packages.retry")}
          </Button>
          <CollapsibleTrigger
            render={<Button variant="ghost" size="xs" className="h-6 gap-1 px-1.5 text-[11px] font-normal text-on-error-container" />}
            data-testid={`package-log-toggle-${ecosystem}`}
          >
            <ChevronRight aria-hidden className={cn("size-3 transition-transform", open && "rotate-90")} />
            {open ? t("packages.hideLog") : t("packages.showLog")}
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <pre
            data-testid={`package-log-${ecosystem}`}
            className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-surface-card p-2 font-mono text-[11px] text-on-surface-variant"
          >
            {status.log.length > 0 ? status.log.join("\n") : t("packages.noLog")}
          </pre>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

function PackageRow({
  dependency,
  trusted,
  onSave,
  onRemove,
}: {
  dependency: Dependency;
  trusted: boolean;
  onSave: PackagesPanelProps["onSave"];
  onRemove: PackagesPanelProps["onRemove"];
}) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const name = dependencyName(dependency);
  const testId = `package-row-${dependencyKey(dependency)}`;
  if (editing) {
    return (
      <li data-testid={testId}>
        <PackageEditor
          initial={dependency}
          defaultLanguage={dependency.language}
          onCancel={() => setEditing(false)}
          onSubmit={(next) => {
            setEditing(false);
            onSave(next, dependency);
          }}
        />
      </li>
    );
  }
  const detail = [
    ...(dependency.features ?? []),
    ...(dependency.extras ?? []).map((extra) => `[${extra}]`),
    ...(dependency.defaultFeatures === false ? ["no-default"] : []),
  ].join(", ");
  // An unpinned package shows no version: the name gets the room.
  const version = dependency.version === "" || dependency.version === "*" ? null : dependency.version;
  return (
    <li
      data-testid={testId}
      className="group/row relative flex items-center gap-2 rounded-[10px] border border-divider bg-surface-card py-1.5 pr-2.5 pl-3"
    >
      {(dependency.language === "js" || dependency.language === "ts") && <LanguageGlyph language={dependency.language} size={12} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-mono text-[12.5px] text-on-surface" title={name}>
          {name}
        </span>
        {detail && (
          <span className="truncate font-mono text-[11px] text-on-surface-muted" title={detail}>
            {detail}
          </span>
        )}
      </div>
      {version && (
        <span className="max-w-[40%] shrink-0 truncate font-mono text-[11px] tabular-nums text-on-surface-variant" title={version}>
          {version}
        </span>
      )}
      {/* The actions float over the end of the row when it is hovered or reached by keyboard, so they take no room. */}
      <div className="absolute inset-y-0 right-0 flex items-center gap-0.5 rounded-r-[10px] bg-surface-card pr-1.5 pl-2 opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={!trusted}
          onClick={() => setEditing(true)}
          aria-label={t("packages.edit", { name })}
          className="text-on-surface-muted hover:text-primary"
        >
          <Pencil aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => onRemove(dependency)}
          aria-label={t("packages.remove", { name })}
          className="text-on-surface-muted hover:text-error"
        >
          <X aria-hidden />
        </Button>
      </div>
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
  const installed = groups.some((g) => g.ecosystem !== "rust" && statusOf(statuses, g.ecosystem).state === "ready");
  return (
    <div data-testid="packages-panel" className="flex flex-col gap-4">
      <PackageEditor defaultLanguage={defaultLanguage} disabled={!trusted} onSubmit={(dep) => onSave(dep)} />

      {!trusted && (
        <p data-testid="packages-restricted" className="-mt-2 flex items-start gap-1.5 text-[12px] text-on-surface-muted">
          <Lock aria-hidden className="mt-0.5 size-3 shrink-0" />
          {dependencies.length > 0 ? t("packages.restrictedPaused") : t("packages.restricted")}
        </p>
      )}

      {groups.length === 0 && trusted && <p className="-mt-2 text-[12px] text-on-surface-muted">{t("packages.empty")}</p>}

      {groups.map(({ ecosystem, deps }) => {
        const status = statusOf(statuses, ecosystem);
        return (
          <section key={ecosystem} data-testid={`package-group-${ecosystem}`} className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-1">
              <h3 className="flex items-center gap-1.5 whitespace-nowrap text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">
                <LanguageGlyph language={ecosystem === "js" ? "ts" : ecosystem} size={12} />
                <span>{ecosystem === "js" ? "TS / JS" : t(`lang.${ecosystem}`)}</span>
                {ecosystem === "js" && (
                  <span data-testid="package-manager" className="font-mono font-normal normal-case tracking-normal">
                    · {manager}
                  </span>
                )}
              </h3>
              <InstallStatus ecosystem={ecosystem} status={status} />
            </div>
            {status.state === "error" && <FailureDetails ecosystem={ecosystem} status={status} onRetry={onRetry} />}
            <ul className="flex flex-col gap-1">
              {deps.map((dep) => (
                <PackageRow key={dependencyKey(dep)} dependency={dep} trusted={trusted} onSave={onSave} onRemove={onRemove} />
              ))}
            </ul>
          </section>
        );
      })}

      {installed && <p className="text-[11px] text-on-surface-muted">{t("packages.restartHint")}</p>}
    </div>
  );
}
