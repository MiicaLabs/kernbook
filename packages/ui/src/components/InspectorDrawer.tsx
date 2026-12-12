import { useState } from "react";
import { Lock, Plus, Sparkles, X } from "lucide-react";
import { Button } from "../primitives/button";
import { Input } from "../primitives/input";
import { ScrollArea } from "../primitives/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../primitives/tabs";

export interface CrateEntry {
  name: string;
  version: string;
  features: string[];
  compiling?: boolean;
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

export function InspectorDrawer({
  trusted,
  crates,
  onAddCrate,
  onRemoveCrate,
  onCleanCache,
  cacheBytes,
  outlineItems,
}: {
  trusted: boolean;
  crates: CrateEntry[];
  /** `name` or `name@version`. */
  onAddCrate: (spec: string) => void;
  onRemoveCrate: (name: string) => void;
  onCleanCache: () => void;
  cacheBytes: number;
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
          <Tabs defaultValue="crates" className="flex flex-col w-full">
            <TabsList className="w-full grid grid-cols-3 bg-surface-inset border border-divider p-1 rounded-[10px]">
              <TabsTrigger value="crates" className="text-xs rounded-[6px]">
                Crates
              </TabsTrigger>
              <TabsTrigger value="variables" className="text-xs rounded-[6px]">
                Variables
              </TabsTrigger>
              <TabsTrigger value="outline" className="text-xs rounded-[6px]">
                Outline
              </TabsTrigger>
            </TabsList>

            <TabsContent value="crates" className="mt-3 flex flex-col gap-3">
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
                  placeholder={trusted ? "Add crate: name or name@version" : "Add Crate (Paused)"}
                  aria-label="Add Crate"
                  className="h-6 border-0 bg-transparent p-0 text-[13px] shadow-none focus-visible:ring-0"
                />
              </form>

              <div className="flex flex-col gap-2">
                {crates.map((crate) => (
                  <div
                    key={crate.name}
                    className="rounded-[10px] bg-surface-card border border-divider p-3 flex flex-col gap-1.5"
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
                        <button
                          type="button"
                          onClick={() => onRemoveCrate(crate.name)}
                          aria-label={`Remove ${crate.name}`}
                          className="text-on-surface-muted hover:text-primary"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {crate.features.map((feat) => (
                        <span
                          key={feat}
                          className="px-2 py-0.5 rounded-full bg-surface-inset border border-divider font-mono text-[11px] text-on-surface-variant"
                        >
                          {feat}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </TabsContent>

            <TabsContent value="variables" className="mt-3 flex flex-col gap-2">
              <p className="text-[13px] text-on-surface-muted">
                No variables yet. They appear once a kernel session is connected.
              </p>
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
