import { BrandMonogram } from "../components/BrandMonogram";
import { useI18n } from "../i18n";

/** Until the host has answered, a bare window: no shell and no screen that the answer could replace. */
export function BootSplash() {
  const { t } = useI18n();
  return (
    <div className="app-viewport flex flex-col bg-surface">
      <div data-tauri-drag-region className="h-11 shrink-0 border-b border-divider bg-surface-panel" />
      <div role="status" aria-label={t("app.loading")} className="flex flex-1 items-center justify-center">
        <BrandMonogram size={32} />
      </div>
    </div>
  );
}
