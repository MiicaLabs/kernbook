import { useEffect, useState } from "react";
import { mirrorStore, useMirror } from "../stores/mirrorStore";
import { Lock, Plus, RefreshCw, X } from "lucide-react";
import { useI18n } from "../i18n";
import { Badge } from "../primitives/badge";
import { Button } from "../primitives/button";
import { Card } from "../primitives/card";
import { Input } from "../primitives/input";
import { ScrollArea } from "../primitives/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../primitives/tabs";
import type { VariableInfo } from "../ports";
import { RustCacheSection } from "./RustCacheSection";

/** Scrolls to an outline entry: a code cell id, or `<cell id>:<n>` for the nth heading of a note. */
export function scrollToOutlineItem(id: string) {
  const [cellId, heading] = id.split(":");
  const cell = document.querySelector(`[data-cell-id="${CSS.escape(cellId)}"]`);
  const target = heading === undefined ? cell : (cell?.querySelectorAll("h1, h2, h3")[Number(heading)] ?? cell);
  // Centered, as the pinned bar does: "start" would slide the target under the sticky notebook title.
  target?.scrollIntoView({ block: "center" });
}

export interface CrateEntry {
  name: string;
  version: string;
  features: string[];
  compiling?: boolean;
}

const ENGINES: { source: VariableInfo["source"]; label: string }[] = [
  { source: "duckdb", label: "SQL" },
  { source: "rust", label: "Rust" },
  { source: "python", label: "Python" },
];

export function InspectorDrawer({
  trusted,
  showCrates,
  crates,
  onAddCrate,
  onRemoveCrate,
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
  /** Crates only apply to Rust cells, so the panel is hidden for a notebook without any. */
  showCrates: boolean;
  crates: CrateEntry[];
  /** `name` or `name@version`. */
  onAddCrate: (spec: string) => void;
  onRemoveCrate: (name: string) => void;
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
  const [crateInput, setCrateInput] = useState("");
  const mirror = useMirror();
  const [tab, setTab] = useState(showCrates ? "crates" : "variables");
  // A cell that starts mirroring brings its tab forward; one that stops gives the tab back.
  useEffect(() => {
    if (mirror.cellId) setTab("mirror");
    else setTab((current) => (current === "mirror" ? "variables" : current));
  }, [mirror.cellId]);
  useEffect(() => {
    if (!showCrates) setTab((current) => (current === "crates" ? "variables" : current));
  }, [showCrates]);
  useEffect(() => {
    if (tabRequest) setTab(tabRequest.tab);
  }, [tabRequest]);
  const tabCount = 2 + Number(showCrates) + Number(!!mirror.cellId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trusted || !crateInput.trim()) return;
    onAddCrate(crateInput.trim());
    setCrateInput("");
  };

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
              {showCrates && (
                <TabsTrigger value="crates" className="text-xs rounded-[6px]">
                  {t("inspector.crates")}
                </TabsTrigger>
              )}
              <TabsTrigger value="variables" className="text-xs rounded-[6px]">
                {t("inspector.variables")}
              </TabsTrigger>
              <TabsTrigger value="outline" className="text-xs rounded-[6px]">
                {t("inspector.outline")}
              </TabsTrigger>
              {mirror.cellId && (
                <TabsTrigger value="mirror" className="text-xs rounded-[6px]">
                  {t("inspector.mirror")}
                </TabsTrigger>
              )}
            </TabsList>

            {showCrates && <TabsContent value="crates" className="mt-3 flex flex-col gap-3">
              <form
                onSubmit={handleSubmit}
                className="flex items-center gap-2 px-3 py-1 rounded-full bg-surface-inset border border-divider focus-within:border-primary/60"
              >
                {trusted ? (
                  <Plus className="w-3.5 h-3.5 text-primary shrink-0" />
                ) : (
                  <Lock className="w-3.5 h-3.5 text-on-surface-muted shrink-0" />
                )}
                <Input
                  value={crateInput}
                  onChange={(e) => setCrateInput(e.target.value)}
                  disabled={!trusted}
                  placeholder={trusted ? t("inspector.addCrate") : t("inspector.addCratePaused")}
                  aria-label={t("inspector.addCrateLabel")}
                  className="h-6 border-0 bg-transparent p-0 text-[13px] shadow-none focus-visible:ring-0"
                />
              </form>

              <div className="flex flex-col gap-2">
                {crates.map((crate) => (
                  <Card
                    key={crate.name}
                    size="sm"
                    className="rounded-[10px] gap-1.5 p-3 ring-0 border border-divider bg-surface-card"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[14px] font-medium text-on-surface">
                        {crate.name}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-mono text-[11px] tabular-nums ${
                            crate.compiling ? "text-amber" : "text-on-surface-variant"
                          }`}
                        >
                          {crate.version}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => onRemoveCrate(crate.name)}
                          aria-label={t("inspector.removeCrate", { name: crate.name })}
                          className="size-4 text-on-surface-muted hover:bg-transparent hover:text-primary"
                        >
                          <X className="size-3" />
                        </Button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {crate.features.map((feat) => (
                        <Badge
                          key={feat}
                          variant="outline"
                          className="h-auto border-divider bg-surface-inset font-mono text-[11px] font-normal text-on-surface-variant"
                        >
                          {feat}
                        </Badge>
                      ))}
                    </div>
                  </Card>
                ))}
              </div>
            </TabsContent>}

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
