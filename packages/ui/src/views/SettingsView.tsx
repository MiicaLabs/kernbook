import { useState } from "react";
import { Switch } from "../primitives/switch";

export interface AppPreferences {
  dark: boolean;
  reduceMotion: boolean;
  fullWidth: boolean;
  showCounters: boolean;
  prewarmCrates: boolean;
  craneliftNightly: boolean;
  cleanGitDiffs: boolean;
  keymap: "macos" | "vim" | "emacs";
  defaultFormat: "md" | "ipynb";
}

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
    { id: "editor", label: "Editor & Keymaps" },
    { id: "rust-cargo", label: "Rust & Cargo" },
    { id: "notebooks-git", label: "Notebooks & Git" },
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
            Editor &amp; Typography
          </h2>

          <SettingRow label="Keymap">
            <div className="inline-flex p-0.5 rounded-full bg-surface-inset border border-divider gap-0.5">
              {(["macos", "vim", "emacs"] as const).map((km) => (
                <SegmentBtn
                  key={km}
                  active={prefs.keymap === km}
                  onClick={() => onUpdate({ keymap: km })}
                >
                  {km === "macos" ? "Default macOS" : km === "vim" ? "Vim" : "Emacs"}
                </SegmentBtn>
              ))}
            </div>
          </SettingRow>

          <SettingRow label="Show Execution Counters [1]" divider>
            <Switch
              checked={prefs.showCounters}
              onCheckedChange={(showCounters) => onUpdate({ showCounters })}
            />
          </SettingRow>
        </section>

        <section
          id="rust-cargo"
          className="rounded-[14px] bg-surface-card border border-divider cell-elevation p-4 flex flex-col gap-3"
        >
          <h2 className="text-[18px] font-semibold tracking-[-0.2px] text-on-surface">
            Rust &amp; Cargo
          </h2>

          <SettingRow label="Pre-warm Crates on Add">
            <Switch
              checked={prefs.prewarmCrates}
              onCheckedChange={(prewarmCrates) => onUpdate({ prewarmCrates })}
            />
          </SettingRow>

          <SettingRow label="Use Nightly + Cranelift Codegen" divider>
            <Switch
              checked={prefs.craneliftNightly}
              onCheckedChange={(craneliftNightly) => onUpdate({ craneliftNightly })}
            />
          </SettingRow>
        </section>

        <section
          id="notebooks-git"
          className="rounded-[14px] bg-surface-card border border-divider cell-elevation p-4 flex flex-col gap-3"
        >
          <h2 className="text-[18px] font-semibold tracking-[-0.2px] text-on-surface">
            Notebooks &amp; Git
          </h2>

          <SettingRow label="Default format">
            <div className="inline-flex p-0.5 rounded-full bg-surface-inset border border-divider gap-0.5">
              <SegmentBtn
                active={prefs.defaultFormat === "md"}
                onClick={() => onUpdate({ defaultFormat: "md" })}
              >
                Markdown (.md)
              </SegmentBtn>
              <SegmentBtn
                active={prefs.defaultFormat === "ipynb"}
                onClick={() => onUpdate({ defaultFormat: "ipynb" })}
              >
                Jupyter (.ipynb)
              </SegmentBtn>
            </div>
          </SettingRow>

          <SettingRow label="Keep outputs out of .md (cache in SQLite) — Clean Git Diffs" divider>
            <Switch
              checked={prefs.cleanGitDiffs}
              onCheckedChange={(cleanGitDiffs) => onUpdate({ cleanGitDiffs })}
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
    <button
      type="button"
      onClick={onClick}
      className={`px-3 py-0.5 rounded-full text-[11px] font-medium transition-colors ${
        active
          ? "bg-surface-card text-on-surface shadow-xs"
          : "text-on-surface-variant hover:text-on-surface"
      }`}
    >
      {children}
    </button>
  );
}
