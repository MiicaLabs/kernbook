import { useI18n } from "../../i18n";
import { specText } from "../../lib/dependencies";
import type { DependencyLanguage } from "../../ports";
import { toDependency, type Options } from "./options";

/** What the field and options add up to, in words: shown once an option is set, so its effect is visible before Enter. */
export function InstallPreview({ language, text, options }: { language: DependencyLanguage; text: string; options: Options }) {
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
    <p data-testid="package-preview" className="rounded-md bg-surface-inset px-2 py-1.5 type-caption text-on-surface-variant">
      {t("packages.preview.label")} <span className="font-mono text-on-surface">{parts.join(" ")}</span>
    </p>
  );
}
