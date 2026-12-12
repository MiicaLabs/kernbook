import { FilePlus2, FolderOpen } from "lucide-react";
import { BrandMonogram } from "../components/BrandMonogram";

export function WelcomeView({
  onNewNotebook,
  onOpenNotebook,
  onOpenDoctor,
  onAutoConfigure,
}: {
  onNewNotebook: () => void;
  onOpenNotebook: () => void;
  onOpenDoctor: () => void;
  /** Set when Doctor found something Auto-Configure can repair. */
  onAutoConfigure?: () => void;
}) {
  return (
    <div className="h-full flex items-center justify-center px-6">
      <div className="w-full max-w-[720px] flex flex-col items-center text-center gap-5">
        <BrandMonogram size={48} />

        <div className="flex flex-col gap-1.5">
          <h1 className="text-[24px] leading-8 font-semibold tracking-[-0.4px] text-on-surface">
            Start thinking in code.
          </h1>
          <p className="text-[14px] text-on-surface-variant">
            Plain Markdown notebooks on your Mac. Run Rust and Python, with more languages to come.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full mt-2">
          <StarterCard
            icon={<FilePlus2 className="w-5 h-5 text-primary" />}
            title="New Notebook"
            subtitle="Rust or Python cells • Plain .md"
            onClick={onNewNotebook}
          />
          <StarterCard
            icon={<FolderOpen className="w-5 h-5 text-on-surface-variant" />}
            title="Open Notebook"
            subtitle="Plain .md files"
            onClick={onOpenNotebook}
          />
        </div>

        <div className="mt-2 px-4 py-2 rounded-full bg-surface-inset border border-divider text-xs text-on-surface-variant flex items-center gap-2">
          <span>Check your kernels and runtimes anytime.</span>
          <button
            type="button"
            onClick={onOpenDoctor}
            className="text-primary font-medium hover:underline"
          >
            Open Doctor →
          </button>
          {onAutoConfigure && (
            <button
              type="button"
              onClick={onAutoConfigure}
              className="px-2.5 py-0.5 rounded-full bg-surface-panel border border-divider text-on-surface hover:border-outline"
            >
              Auto-Configure Rust
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function StarterCard({
  icon,
  title,
  subtitle,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-[14px] bg-surface-card border border-divider cell-elevation hover:border-outline p-4 flex flex-col items-start text-left gap-1.5 transition-colors cursor-pointer"
    >
      <div className="mb-1">{icon}</div>
      <span className="text-[14px] font-medium text-on-surface">{title}</span>
      <span className="text-xs text-on-surface-muted">{subtitle}</span>
    </button>
  );
}
