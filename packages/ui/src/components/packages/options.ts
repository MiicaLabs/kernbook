import { parseSpec } from "../../lib/dependencies";
import type { Dependency, DependencyLanguage, PackageEcosystem } from "../../ports";

export const ECOSYSTEMS: PackageEcosystem[] = ["rust", "python", "js", "go"];

export const splitList = (text: string) =>
  text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

/** Languages whose packages take more than a name and a version. */
export const hasOptions = (language: DependencyLanguage) => language !== "go";

export interface Options {
  features: string;
  defaultFeatures: boolean;
  extras: string;
  registry: string;
}

export const optionsOf = (dep?: Dependency): Options => ({
  features: dep?.features?.join(", ") ?? "",
  defaultFeatures: dep?.defaultFeatures ?? true,
  extras: dep?.extras?.join(", ") ?? "",
  registry: dep?.registry ?? "",
});

/** Whether an entry carries any option, so the editor opens them when editing it. */
export const hasOptionSet = (dep: Dependency) =>
  !!dep.features?.length || !!dep.extras?.length || !!dep.registry || dep.defaultFeatures === false;

/** The dependency the field and options describe. Defaults stay off the object, so the saved list stays short. */
export function toDependency(language: DependencyLanguage, text: string, options: Options): Dependency {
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
