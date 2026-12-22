import type { Dependency, DependencyLanguage, EcosystemStatus, JsPackageManager, PackageEcosystem } from "../../ports";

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
