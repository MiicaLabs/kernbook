import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { themeStore, useThemeMode } from "../lib/theme-store";
import { Button } from "../primitives/button";
import { Switch } from "../primitives/switch";
import { ToggleGroup, ToggleGroupItem } from "../primitives/toggle-group";
import type { AppPreferences, ThemeMode } from "../ports";

export type { AppPreferences };

export function SettingsView({
  prefs,
  onUpdate,
  trusted,
  onToggleTrust,
  defaultFolder,
  onChooseFolder,
}: {
  prefs: AppPreferences;
  onUpdate: (patch: Partial<AppPreferences>) => void;
  trusted: boolean;
  onToggleTrust: (trusted: boolean) => void;
  defaultFolder: string;
  onChooseFolder: () => void;
}) {
  const [activeSection, setActiveSection] = useState("general");
  const transport = useTransport();
  const [version, setVersion] = useState<string | null>(null);
  const theme = useThemeMode();
  // On until the host says otherwise, which is its default.
  const [prewarm, setPrewarm] = useState(true);
  useEffect(() => {
    transport.getAppVersion().then(setVersion, () => setVersion(null));
  }, [transport]);
  useEffect(() => {
    transport.getPoolState().then((pool) => setPrewarm(pool.prewarm_enabled), () => {});
  }, [transport]);

  const changePrewarm = (enabled: boolean) => {
    setPrewarm(enabled);
    transport.setPrewarmPreference(enabled).catch((err) => {
      setPrewarm(!enabled);
      toast.error(`Could not save the setting: ${String(err)}`);
    });
  };

  const categories = [
    { id: "general", label: "General & Appearance" },
    { id: "editor", label: "Editor" },
    { id: "storage", label: "Storage" },
    { id: "trust", label: "Workspace Trust" },
    { id: "about", label: "About" },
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
            <ToggleGroup
              aria-label="Theme"
              data-testid="theme-select"
              spacing={0.5}
              value={[theme]}
              className="rounded-full border border-divider bg-surface-inset p-0.5"
              // Pressing the chosen mode again would leave the group empty.
              onValueChange={([next]) => next && themeStore.set(next as ThemeMode)}
            >
              {(["system", "light", "dark"] as const).map((mode) => (
                <ToggleGroupItem
                  key={mode}
                  value={mode}
                  className="h-6 rounded-full px-3 text-[11px] text-on-surface-variant hover:bg-transparent hover:text-on-surface aria-pressed:bg-surface-card aria-pressed:font-semibold aria-pressed:text-on-surface aria-pressed:shadow-xs"
                >
                  {mode[0].toUpperCase() + mode.slice(1)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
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

          <SettingRow label="Pre-warm Rust kernel on launch" divider>
            <Switch
              aria-label="Pre-warm Rust kernel on launch"
              data-testid="prewarm-toggle"
              checked={prewarm}
              onCheckedChange={changePrewarm}
            />
          </SettingRow>
        </section>

        <section
          id="storage"
          className="rounded-[14px] bg-surface-card border border-divider cell-elevation p-4 flex flex-col gap-3"
        >
          <h2 className="text-[18px] font-semibold tracking-[-0.2px] text-on-surface">
            Storage
          </h2>
          <SettingRow label="New notebooks are saved in">
            <div className="flex min-w-0 items-center gap-2">
              <code className="truncate text-[12px] text-on-surface" title={defaultFolder}>
                {defaultFolder}
              </code>
              <Button
                variant="outline"
                onClick={onChooseFolder}
                className="h-auto shrink-0 rounded-full border-divider bg-surface-inset px-3 py-1 text-xs"
              >
                Change…
              </Button>
            </div>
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

        <section
          id="about"
          className="rounded-[14px] bg-surface-card border border-divider cell-elevation p-4 flex flex-col gap-3"
        >
          <h2 className="text-[18px] font-semibold tracking-[-0.2px] text-on-surface">
            About
          </h2>
          <SettingRow label="Version">
            <code className="text-[12px] text-on-surface">{version ?? "Unknown"}</code>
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
