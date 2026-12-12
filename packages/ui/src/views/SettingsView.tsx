import { useState } from "react";
import { Button } from "../primitives/button";
import { Switch } from "../primitives/switch";
import type { AppPreferences } from "../ports";

export type { AppPreferences };

export function SettingsView({
  prefs,
  onUpdate,
  trusted,
  onToggleTrust,
}: {
  prefs: AppPreferences;
  onUpdate: (patch: Partial<AppPreferences>) => void;
  trusted: boolean;
  onToggleTrust: (trusted: boolean) => void;
}) {
  const [activeSection, setActiveSection] = useState("general");

  const categories = [
    { id: "general", label: "General & Appearance" },
    { id: "editor", label: "Editor" },
    { id: "trust", label: "Workspace Trust" },
  ];

  return (
    <div className="mx-auto flex items-start gap-6" style={{ maxWidth: 920 }}>
      <nav aria-label="Settings categories" className="w-[180px] shrink-0 flex flex-col gap-1 pt-1">
        {categories.map((cat) => (
          <a
            key={cat.id}
            href={`#${cat.id}`}
            onClick={() => setActiveSection(cat.id)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
              activeSection === cat.id
                ? "bg-primary-container text-on-primary-container"
                : "text-on-surface-variant hover:text-on-surface hover:bg-surface-hover"
            }`}
          >
            {cat.label}
          </a>
        ))}
      </nav>

      <div className="flex-1 min-w-0 flex flex-col gap-3">
        <section
          id="general"
          className="rounded-[14px] bg-surface-card border border-divider cell-elevation p-4 flex flex-col gap-3"
        >
          <h2 className="text-[18px] font-semibold tracking-[-0.2px] text-on-surface">
            Appearance
          </h2>

          <SettingRow label="Theme">
            <div className="inline-flex p-0.5 rounded-full bg-surface-inset border border-divider gap-0.5">
              <SegmentBtn active={!prefs.dark} onClick={() => onUpdate({ dark: false })}>
                Light
              </SegmentBtn>
              <SegmentBtn active={prefs.dark} onClick={() => onUpdate({ dark: true })}>
                Dark
              </SegmentBtn>
            </div>
          </SettingRow>

          <SettingRow label="Reduce Motion" divider>
            <Switch
              checked={prefs.reduceMotion}
              onCheckedChange={(reduceMotion) => onUpdate({ reduceMotion })}
            />
          </SettingRow>

          <SettingRow label="Canvas Width" divider>
            <div className="inline-flex p-0.5 rounded-full bg-surface-inset border border-divider gap-0.5">
              <SegmentBtn active={!prefs.fullWidth} onClick={() => onUpdate({ fullWidth: false })}>
                Readable 860px
              </SegmentBtn>
              <SegmentBtn active={prefs.fullWidth} onClick={() => onUpdate({ fullWidth: true })}>
                Full Width
              </SegmentBtn>
            </div>
          </SettingRow>
        </section>

        <section
          id="editor"
          className="rounded-[14px] bg-surface-card border border-divider cell-elevation p-4 flex flex-col gap-3"
        >
          <h2 className="text-[18px] font-semibold tracking-[-0.2px] text-on-surface">
            Editor
          </h2>

          <SettingRow label="Show Execution Counters [1]">
            <Switch
              checked={prefs.showCounters}
              onCheckedChange={(showCounters) => onUpdate({ showCounters })}
            />
          </SettingRow>
        </section>

        <section
          id="trust"
          className="rounded-[14px] bg-surface-card border border-divider cell-elevation p-4 flex flex-col gap-3"
        >
          <h2 className="text-[18px] font-semibold tracking-[-0.2px] text-on-surface">
            Workspace Trust
          </h2>
          <SettingRow label="Trust current workspace (allow Rust/Python execution & Cargo build scripts)">
            <Switch checked={trusted} onCheckedChange={onToggleTrust} />
          </SettingRow>
        </section>
      </div>
    </div>
  );
}

function SettingRow({
  label,
  divider = false,
  children,
}: {
  label: string;
  divider?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-3 ${
        divider ? "pt-2.5 border-t border-divider" : ""
      }`}
    >
      <span className="text-[13px] text-on-surface-variant">{label}</span>
      {children}
    </div>
  );
}

function SegmentBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      onClick={onClick}
      className={`h-auto rounded-full px-3 py-0.5 text-[11px] hover:bg-transparent ${
        active
          ? "bg-surface-card text-on-surface shadow-xs hover:bg-surface-card"
          : "text-on-surface-variant hover:text-on-surface"
      }`}
    >
      {children}
    </Button>
  );
}
