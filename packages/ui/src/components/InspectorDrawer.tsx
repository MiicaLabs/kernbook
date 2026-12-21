import { useEffect, useState } from "react";
import { mirrorStore, useMirror } from "../stores/mirrorStore";
import { RefreshCw, X } from "lucide-react";
import { useI18n } from "../i18n";
import { Badge } from "../primitives/badge";
import { Button } from "../primitives/button";
import { Card } from "../primitives/card";
import { ScrollArea } from "../primitives/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../primitives/tabs";
import type { VariableInfo } from "../ports";
import { HistoryPanel, type HistoryPanelProps } from "./HistoryPanel";
import { PackagesPanel, type PackagesPanelProps } from "./PackagesPanel";
import { RustCacheSection } from "./RustCacheSection";

/** Scrolls to an outline entry: a code cell id, or `<cell id>:<n>` for the nth heading of a note. */
export function scrollToOutlineItem(id: string) {
  const [cellId, heading] = id.split(":");
  const cell = document.querySelector(`[data-cell-id="${CSS.escape(cellId)}"]`);
  const target = heading === undefined ? cell : (cell?.querySelectorAll("h1, h2, h3")[Number(heading)] ?? cell);
  // Centered, as the pinned bar does: "start" would slide the target under the sticky notebook title.
  target?.scrollIntoView({ block: "center" });
}

const ENGINES: { source: VariableInfo["source"]; label: string }[] = [
  { source: "duckdb", label: "SQL" },
  { source: "rust", label: "Rust" },
  { source: "python", label: "Python" },
];

export function InspectorDrawer({
  trusted,
  packages,
  history = null,
  width,
  activeCellLanguage,
  cacheBytes,
  onClearCache,
  variables,
  variablesLoading,
  onRefreshVariables,
  outlineItems,
  tabRequest = null,
}: {
  trusted: boolean;
  /** The notebook's packages; null hides the tab, as for a notebook with nothing but SQL. */
  packages: PackagesPanelProps | null;
  /** The notebook's revisions; absent hides the tab, as for a notebook that was never saved. */
  history?: HistoryPanelProps | null;
  /** Width in px, set by the resize handle. */
  width: number;
  /** Language of the cell being edited; the cache section only shows for Rust. */
  activeCellLanguage?: string;
  /** Size of the shared EvCxR cache; the section is hidden while it is empty. */
  cacheBytes: number;
  onClearCache: () => void;
  variables: VariableInfo[];
  variablesLoading: boolean;
  onRefreshVariables: () => void;
  outlineItems: { id: string; label: string; level?: 1 | 2 | 3; accent?: "amber" | "default" }[];
  /** Brings a tab forward, for the status bar's shortcuts. */
  tabRequest?: { tab: string; at: number } | null;
}) {
  const { t } = useI18n();
  const mirror = useMirror();
  const showPackages = packages !== null;
  const showHistory = history !== null;
  const [tab, setTab] = useState(showPackages ? "packages" : "variables");
  // A cell that starts mirroring brings its tab forward; one that stops gives the tab back.
  useEffect(() => {
    if (mirror.cellId) setTab("mirror");
    else setTab((current) => (current === "mirror" ? "variables" : current));
  }, [mirror.cellId]);
  useEffect(() => {
    if (!showPackages) setTab((current) => (current === "packages" ? "variables" : current));
  }, [showPackages]);
  useEffect(() => {
    if (!showHistory) setTab((current) => (current === "history" ? "variables" : current));
  }, [showHistory]);
  useEffect(() => {
    if (tabRequest) setTab(tabRequest.tab);
  }, [tabRequest]);
  const tabCount = 2 + Number(showPackages) + Number(showHistory) + Number(!!mirror.cellId);

  return (
    <aside
      data-testid="sidebar-right"
      style={{ width }}
      className="shrink-0 bg-surface-panel border-l border-divider flex flex-col justify-between"
    >
      <ScrollArea className="flex-1">
        <div className="p-3">
          <Tabs value={tab} onValueChange={(value) => setTab(String(value))} className="flex flex-col w-full">
            <TabsList
              style={{ gridTemplateColumns: `repeat(${tabCount}, minmax(0, 1fr))` }}
              className={`w-full grid bg-surface-inset border border-divider p-1 rounded-[10px]`}
            >
              {showPackages && (
                <TabsTrigger value="packages" className="text-xs rounded-[6px]">
                  {t("inspector.packages")}
                </TabsTrigger>
              )}
              <TabsTrigger value="variables" className="text-xs rounded-[6px]">
                {t("inspector.variables")}
              </TabsTrigger>
              <TabsTrigger value="outline" className="text-xs rounded-[6px]">
                {t("inspector.outline")}
              </TabsTrigger>
              {showHistory && (
                <TabsTrigger value="history" className="text-xs rounded-[6px]">
                  {t("inspector.history")}
                </TabsTrigger>
              )}
              {mirror.cellId && (
                <TabsTrigger value="mirror" className="text-xs rounded-[6px]">
                  {t("inspector.mirror")}
                </TabsTrigger>
              )}
            </TabsList>

            {packages && (
              <TabsContent value="packages" className="mt-3">
                <PackagesPanel {...packages} />
              </TabsContent>
            )}

            <TabsContent value="variables" className="mt-3 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-on-surface-muted tabular-nums">
                  {variables.length === 1 ? t("inspector.variableOne") : t("inspector.variableCount", { count: variables.length })}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onRefreshVariables}
                  disabled={!trusted || variablesLoading}
                  className="h-6 px-2 rounded-full text-[11px] text-on-surface-variant hover:text-primary gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${variablesLoading ? "animate-spin" : ""}`} />
                  <span>{t("inspector.refresh")}</span>
                </Button>
              </div>

              {variables.length === 0 && (
                <p className="text-[13px] text-on-surface-muted">
                  {trusted
                    ? t("inspector.noVariables")
                    : t("inspector.restricted")}
                </p>
              )}

              {ENGINES.map(({ source, label }) => {
                const group = variables.filter((v) => v.source === source);
                if (group.length === 0) return null;
                return (
                  <section key={source} className="flex flex-col gap-1.5">
                    <h3 className="px-1 text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">
                      {label}
                    </h3>
                    {group.map((v) => (
                      <Card
                        key={v.name}
                        size="sm"
                        className="rounded-[10px] gap-1 px-3 py-2 ring-0 border border-divider bg-surface-card"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[13px] text-on-surface truncate" title={v.name}>
                            {v.name}
                          </span>
                          <Badge
                            variant="outline"
                            className="h-auto max-w-[45%] justify-start truncate border-divider bg-surface-inset font-mono text-[11px] font-normal text-on-surface-variant"
                            title={v.var_type}
                          >
                            {v.var_type}
                          </Badge>
                        </div>
                        {v.value_preview && (
                          <span
                            className="font-mono text-[11px] text-on-surface-variant truncate"
                            title={v.value_preview}
                          >
                            {v.value_preview}
                          </span>
                        )}
                      </Card>
                    ))}
                  </section>
                );
              })}
            </TabsContent>

            <TabsContent value="outline" className="mt-3 flex flex-col gap-1">
              {outlineItems.map((item) => (
                <Button
                  key={item.id}
                  variant="ghost"
                  onClick={() => scrollToOutlineItem(item.id)}
                  style={{ paddingLeft: 10 + ((item.level ?? 1) - 1) * 12 }}
                  className={`h-auto justify-start pr-2.5 py-1.5 rounded-[6px] font-mono text-[11px] font-normal ${
                    item.accent === "amber"
                      ? "text-amber bg-amber-container/40"
                      : "text-on-surface-variant hover:bg-surface-hover"
                  }`}
                >
                  <span className="truncate">{item.label}</span>
                </Button>
              ))}
            </TabsContent>
            {history && (
              <TabsContent value="history" className="mt-3">
                <HistoryPanel {...history} />
              </TabsContent>
            )}
            {mirror.cellId && (
              <TabsContent value="mirror" className="mt-3 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium uppercase tracking-wide text-on-surface-muted">{t("inspector.mirror")}</span>
                  <Button variant="ghost" size="icon-xs" aria-label={t("cellActions.unmirror")} onClick={mirrorStore.clear}>
                    <X />
                  </Button>
                </div>
                <div ref={mirrorStore.setTarget} data-testid="inspector-mirror" />
                <p className="text-[11px] text-on-surface-muted">{t("inspector.mirrorHint")}</p>
              </TabsContent>
            )}
          </Tabs>
        </div>
      </ScrollArea>

      {activeCellLanguage === "rust" && cacheBytes > 0 && (
        <RustCacheSection bytes={cacheBytes} onClear={onClearCache} />
      )}
    </aside>
  );
}
