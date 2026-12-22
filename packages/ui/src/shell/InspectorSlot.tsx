import type { ComponentProps } from "react";
import { InspectorDrawer } from "../components/InspectorDrawer";
import { ResizeHandle } from "../components/ResizeHandle";
import { useI18n } from "../i18n";
import { layoutStore, MIN_SIDEBAR } from "../lib/layout-store";

/** The right column: its resize handle and the Inspector drawer. */
export function InspectorSlot({
  maxWidth,
  onResize,
  ...drawer
}: ComponentProps<typeof InspectorDrawer> & { maxWidth: number; onResize: (width: number) => void }) {
  const { t } = useI18n();
  return (
    <>
      <ResizeHandle
        side="right"
        label={t("app.resizeInspector")}
        width={drawer.width}
        min={MIN_SIDEBAR}
        max={maxWidth}
        onResize={onResize}
        onReset={() => layoutStore.reset("right")}
      />
      <InspectorDrawer {...drawer} />
    </>
  );
}
