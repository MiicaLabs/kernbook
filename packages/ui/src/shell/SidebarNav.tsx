import type { ReactNode } from "react";
import { Cpu, KeyRound, Settings, ShieldCheck } from "lucide-react";
import { useI18n } from "../i18n";
import { Button } from "../kit";
import { shortcutLabel } from "../lib/shortcuts";
import { Kbd } from "../primitives/kbd";
import type { ActiveRoute } from "./notebook-helpers";

function SidebarBtn({
  active,
  onClick,
  icon,
  label,
  trailing,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
  trailing?: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      onClick={onClick}
      className={`h-auto justify-between rounded-full px-2.5 py-1.5 type-label ${
        active
          ? "bg-primary-container text-on-primary-container hover:bg-primary-container"
          : "text-on-surface-variant hover:text-on-surface hover:bg-surface-hover"
      }`}
    >
      <span className="flex items-center gap-2">
        {icon}
        <span>{label}</span>
      </span>
      {trailing}
    </Button>
  );
}

/** The tool pages at the foot of the sidebar. */
export function SidebarNav({ view, onNavigate }: { view: ActiveRoute; onNavigate: (route: ActiveRoute) => void }) {
  const { t } = useI18n();
  return (
    <div className="mt-auto p-3 border-t border-divider flex flex-col gap-1">
      <SidebarBtn
        active={view === "runtimes"}
        onClick={() => onNavigate("runtimes")}
        icon={<Cpu className="w-3.5 h-3.5" />}
        label={t("app.nav.runtimes")}
      />
      <SidebarBtn
        active={view === "secrets"}
        onClick={() => onNavigate("secrets")}
        icon={<KeyRound className="w-3.5 h-3.5" />}
        label={t("app.nav.secrets")}
        trailing={<Kbd>{shortcutLabel("secrets")}</Kbd>}
      />
      <SidebarBtn
        active={view === "doctor"}
        onClick={() => onNavigate("doctor")}
        icon={<ShieldCheck className="w-3.5 h-3.5" />}
        label={t("app.nav.doctor")}
      />
      <SidebarBtn
        active={view === "settings"}
        onClick={() => onNavigate("settings")}
        icon={<Settings className="w-3.5 h-3.5" />}
        label={t("app.nav.settings")}
        trailing={<Kbd>{shortcutLabel("settings")}</Kbd>}
      />
    </div>
  );
}
