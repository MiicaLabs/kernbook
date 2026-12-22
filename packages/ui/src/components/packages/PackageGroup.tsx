import { useI18n } from "../../i18n";
import { dependencyKey } from "../../lib/dependencies";
import type { Dependency, EcosystemStatus, JsPackageManager, PackageEcosystem } from "../../ports";
import { LanguageGlyph } from "../LanguageGlyph";
import { FailureDetails } from "./FailureDetails";
import { InstallStatus } from "./InstallStatus";
import { PackageRow } from "./PackageRow";
import type { PackagesPanelProps } from "./types";

/** One ecosystem: its heading and install state, the failure if any, and its packages. */
export function PackageGroup({
  ecosystem,
  deps,
  status,
  manager,
  trusted,
  onSave,
  onRemove,
  onRetry,
}: {
  ecosystem: PackageEcosystem;
  deps: Dependency[];
  status: EcosystemStatus;
  manager: JsPackageManager;
  trusted: boolean;
  onSave: PackagesPanelProps["onSave"];
  onRemove: PackagesPanelProps["onRemove"];
  onRetry: PackagesPanelProps["onRetry"];
}) {
  const { t } = useI18n();
  return (
    <section data-testid={`package-group-${ecosystem}`} className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-1">
        <h3 className="flex items-center gap-1.5 whitespace-nowrap type-overline text-on-surface-muted">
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
}
