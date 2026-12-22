import { useI18n } from "../../i18n";
import type { SecretScope } from "../../ports";
import { Button } from "../../kit";

/** Switches between the folder's secrets and the global ones; the folder's need an open folder. */
export function ScopeTabs({
  scope,
  workspace,
  onChange,
}: {
  scope: SecretScope;
  workspace: string;
  onChange: (scope: SecretScope) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2">
      {(["Workspace", "Global"] as const).map((s) => (
        <Button
          key={s}
          variant="ghost"
          disabled={s === "Workspace" && !workspace}
          title={s === "Workspace" && !workspace ? t("secrets.openFolderFirst") : undefined}
          onClick={() => onChange(s)}
          className={`h-auto rounded-full px-3 py-1 type-label ${
            scope === s
              ? "bg-primary-container text-on-primary-container hover:bg-primary-container"
              : "border-divider bg-surface-panel text-on-surface-variant hover:bg-surface-panel hover:text-on-surface"
          }`}
        >
          {t(`secrets.scope.${s}`)}
        </Button>
      ))}
    </div>
  );
}
