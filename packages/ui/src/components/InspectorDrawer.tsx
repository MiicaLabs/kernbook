import { useState } from "react";
import { Lock, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import { Badge } from "../primitives/badge";
import { Button } from "../primitives/button";
import { Card } from "../primitives/card";
import { Input } from "../primitives/input";
import { ScrollArea } from "../primitives/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../primitives/tabs";
import type { VariableInfo } from "../ports";

export interface CrateEntry {
  name: string;
  version: string;
  features: string[];
  compiling?: boolean;
}

const ENGINES: { source: VariableInfo["source"]; label: string }[] = [
  { source: "duckdb", label: "DuckDB" },
  { source: "rust", label: "Rust" },
  { source: "python", label: "Python" },
];

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

export function InspectorDrawer({
  trusted,
  showCrates,
  crates,
  onAddCrate,
  onRemoveCrate,
  onCleanCache,
  cacheBytes,
  variables,
  variablesLoading,
  onRefreshVariables,
  outlineItems,
}: {
  trusted: boolean;
  /** Crates only apply to Rust cells, so the panel is hidden for a notebook without any. */
  showCrates: boolean;
  crates: CrateEntry[];
  /** `name` or `name@version`. */
  onAddCrate: (spec: string) => void;
  onRemoveCrate: (name: string) => void;
  onCleanCache: () => void;
  cacheBytes: number;
  variables: VariableInfo[];
  variablesLoading: boolean;
  onRefreshVariables: () => void;
  outlineItems: { id: string; label: string; level?: 1 | 2 | 3; accent?: "amber" | "default" }[];
}) {
  const [crateInput, setCrateInput] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trusted || !crateInput.trim()) return;
    onAddCrate(crateInput.trim());
    setCrateInput("");
  };

  return (
    <aside className="w-[270px] shrink-0 bg-surface-panel border-l border-divider flex flex-col justify-between">
      <ScrollArea className="flex-1">
        <div className="p-3">
          <Tabs
            key={String(showCrates)}
            defaultValue={showCrates ? "crates" : "variables"}
            className="flex flex-col w-full"
          >
            <TabsList
              className={`w-full grid ${showCrates ? "grid-cols-3" : "grid-cols-2"} bg-surface-inset border border-divider p-1 rounded-[10px]`}
            >
              {showCrates && (
                <TabsTrigger value="crates" className="text-xs rounded-[6px]">
                  Crates
                </TabsTrigger>
              )}
              <TabsTrigger value="variables" className="text-xs rounded-[6px]">
                Variables
              </TabsTrigger>
              <TabsTrigger value="outline" className="text-xs rounded-[6px]">
                Outline
              </TabsTrigger>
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
                  placeholder={trusted ? "Add crate (name@ver)" : "Add Crate (Paused)"}
                  aria-label="Add Crate"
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
                          aria-label={`Remove ${crate.name}`}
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
                  {variables.length} {variables.length === 1 ? "variable" : "variables"}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onRefreshVariables}
                  disabled={!trusted || variablesLoading}
                  className="h-6 px-2 rounded-full text-[11px] text-on-surface-variant hover:text-primary gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${variablesLoading ? "animate-spin" : ""}`} />
                  <span>Refresh</span>
                </Button>
              </div>

              {variables.length === 0 && (
                <p className="text-[13px] text-on-surface-muted">
                  {trusted
                    ? "No variables or tables yet. Run a cell that defines one, or create a table in a SQL cell."
                    : "Restricted Mode: trust this workspace to inspect variables."}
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
                <div
                  key={item.id}
                  style={{ paddingLeft: 10 + ((item.level ?? 1) - 1) * 12 }}
                  className={`pr-2.5 py-1.5 rounded-[6px] font-mono text-[11px] truncate ${
                    item.accent === "amber"
                      ? "text-amber bg-amber-container/40"
                      : "text-on-surface-variant hover:bg-surface-hover"
                  }`}
                >
                  {item.label}
                </div>
              ))}
            </TabsContent>
          </Tabs>
        </div>
      </ScrollArea>

      <div className="px-3 py-2 border-t border-divider flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-on-surface-muted tabular-nums whitespace-nowrap">
          Shared Cargo Cache • {formatBytes(cacheBytes)}
        </span>
        <Button
          variant="ghost"
          size="sm"
          onClick={onCleanCache}
          className="h-6 px-2 rounded-full text-[11px] text-on-surface-variant hover:text-primary gap-1"
        >
          <Sparkles className="w-3 h-3" />
          <span>Clean</span>
        </Button>
      </div>
    </aside>
  );
}
