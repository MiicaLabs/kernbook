import type {
  CrateDependency,
  Dependency,
  DependencyLanguage,
  EcosystemStatus,
  NotebookDocument,
  PackageEcosystem,
} from "../ports";

/** Languages in the order the Packages panel lists them. */
export const DEPENDENCY_LANGUAGES: readonly DependencyLanguage[] = ["rust", "python", "ts", "js", "go"];

/** `js` and `ts` share one package world. */
export const ecosystemOf = (language: DependencyLanguage): PackageEcosystem =>
  language === "ts" || language === "js" ? "js" : language;

/** The name a dependency is known by: a Go module path may stand in for `name`. */
export const dependencyName = (dep: Dependency): string =>
  dep.language === "go" && dep.module ? dep.module : dep.name;

/** Identity of a dependency within a notebook: one entry per language and name. */
export const dependencyKey = (dep: Dependency): string => `${dep.language}:${dependencyName(dep)}`;

const fromCrate = (crate: CrateDependency): Dependency => ({
  language: "rust",
  name: crate.name,
  version: crate.version,
  features: crate.features,
  defaultFeatures: true,
});

/** The notebook's dependencies; a document that only carries `crates` (older hosts) is read as Rust entries. */
export const notebookDependencies = (doc: Pick<NotebookDocument, "crates" | "dependencies">): Dependency[] =>
  doc.dependencies ?? doc.crates.map(fromCrate);

const toCrate = (dep: Dependency): CrateDependency => ({
  name: dep.name,
  version: dep.version,
  features: dep.features ?? [],
});

/** Replaces the notebook's dependencies and keeps the legacy `crates` list equal to the Rust entries. */
export const withDependencies = <T extends NotebookDocument>(doc: T, dependencies: Dependency[]): T => ({
  ...doc,
  dependencies,
  crates: dependencies.filter((d) => d.language === "rust").map(toCrate),
});

/** Adds `next`, or replaces `replacing` (the entry being edited) when given; a same-key entry is overwritten. */
export function upsertDependency(list: Dependency[], next: Dependency, replacing?: Dependency): Dependency[] {
  const drop = new Set([dependencyKey(next), ...(replacing ? [dependencyKey(replacing)] : [])]);
  const at = replacing ? list.findIndex((d) => dependencyKey(d) === dependencyKey(replacing)) : -1;
  const kept = list.filter((d) => !drop.has(dependencyKey(d)));
  if (at < 0) return [...kept, next];
  const index = list.slice(0, at).filter((d) => !drop.has(dependencyKey(d))).length;
  return [...kept.slice(0, index), next, ...kept.slice(index)];
}

export const removeDependency = (list: Dependency[], target: Dependency): Dependency[] =>
  list.filter((d) => dependencyKey(d) !== dependencyKey(target));

/** The version as shown next to the name: `*` or empty means any version. */
export const versionLabel = (dep: Dependency): string => (dep.version === "" ? "latest" : dep.version);

/** A status for each ecosystem, so the panel never has to guess a missing one. */
export const statusOf = (statuses: EcosystemStatus[], ecosystem: PackageEcosystem): EcosystemStatus =>
  statuses.find((s) => s.ecosystem === ecosystem) ?? { ecosystem, state: "idle", log: [] };

/** Whether the notebook has anything the Packages panel can manage: a dependency, or a cell in a language with packages. */
export const hasPackageCells = (doc: Pick<NotebookDocument, "cells">): boolean =>
  doc.cells.some((c) => c.kind === "code" && c.language !== "sql");
