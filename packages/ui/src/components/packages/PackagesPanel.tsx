import { Lock } from "lucide-react";
import { useI18n } from "../../i18n";
import { ecosystemOf, statusOf } from "../../lib/dependencies";
import { ECOSYSTEMS } from "./options";
import { PackageEditor } from "./PackageEditor";
import { PackageGroup } from "./PackageGroup";
import type { PackagesPanelProps } from "./types";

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
        <p data-testid="packages-restricted" className="-mt-2 flex items-start gap-1.5 type-label text-on-surface-muted">
          <Lock aria-hidden className="mt-0.5 size-3 shrink-0" />
          {dependencies.length > 0 ? t("packages.restrictedPaused") : t("packages.restricted")}
        </p>
      )}

      {groups.length === 0 && trusted && <p className="-mt-2 type-label text-on-surface-muted">{t("packages.empty")}</p>}

      {groups.map(({ ecosystem, deps }) => (
        <PackageGroup
          key={ecosystem}
          ecosystem={ecosystem}
          deps={deps}
          status={statusOf(statuses, ecosystem)}
          manager={manager}
          trusted={trusted}
          onSave={onSave}
          onRemove={onRemove}
          onRetry={onRetry}
        />
      ))}

      {installed && <p className="type-caption text-on-surface-muted">{t("packages.restartHint")}</p>}
    </div>
  );
}
