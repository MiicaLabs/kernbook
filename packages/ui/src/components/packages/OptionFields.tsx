import { useI18n } from "../../i18n";
import type { DependencyLanguage } from "../../ports";
import { Input } from "../../primitives/input";
import { Switch } from "../../primitives/switch";
import type { Options } from "./options";

const OPTION_INPUT = "h-7 rounded-md bg-surface-inset px-2 font-mono type-label";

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
        <label htmlFor={id} className="type-label font-medium text-on-surface">
          {label}
        </label>
        <span aria-hidden className="font-mono type-micro text-on-surface-muted">
          {term}
        </span>
      </div>
      <Input id={id} value={value} placeholder={placeholder} aria-describedby={`${id}-help`} onChange={(e) => onChange(e.target.value)} className={OPTION_INPUT} />
      <p id={`${id}-help`} className="type-caption leading-snug text-on-surface-muted">
        {help}
      </p>
    </div>
  );
}

export function OptionFields({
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
                <label htmlFor="package-default-features" className="type-label font-medium text-on-surface">
                  {t("packages.defaultFeatures")}
                </label>
                <span aria-hidden className="font-mono type-micro text-on-surface-muted">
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
            <p id="package-default-features-help" className="type-caption leading-snug text-on-surface-muted">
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
