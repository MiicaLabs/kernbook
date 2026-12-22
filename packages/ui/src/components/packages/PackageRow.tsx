import { Pencil, X } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n";
import { dependencyKey, dependencyName } from "../../lib/dependencies";
import type { Dependency } from "../../ports";
import { Button } from "../../kit";
import { LanguageGlyph } from "../LanguageGlyph";
import { PackageEditor } from "./PackageEditor";
import type { PackagesPanelProps } from "./types";

export function PackageRow({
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
      className="group/row relative flex items-center gap-2 rounded-md border border-divider bg-surface-card py-1.5 pr-2.5 pl-3"
    >
      {(dependency.language === "js" || dependency.language === "ts") && <LanguageGlyph language={dependency.language} size={12} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-mono type-body text-on-surface" title={name}>
          {name}
        </span>
        {detail && (
          <span className="truncate font-mono type-caption text-on-surface-muted" title={detail}>
            {detail}
          </span>
        )}
      </div>
      {version && (
        <span className="max-w-[40%] shrink-0 truncate font-mono type-caption tabular-nums text-on-surface-variant" title={version}>
          {version}
        </span>
      )}
      {/* The actions float over the end of the row when it is hovered or reached by keyboard, so they take no room. */}
      <div className="absolute inset-y-0 right-0 flex items-center gap-0.5 rounded-r-md bg-surface-card pr-1.5 pl-2 opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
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
