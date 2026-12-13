import { ShieldAlert } from "lucide-react";
import { Button } from "../primitives/button";

export function RestrictedBanner({
  folder,
  onInspect,
  onTrust,
}: {
  folder: string;
  onInspect: () => void;
  onTrust: () => void;
}) {
  return (
    <div
      role="region"
      aria-label="Restricted Mode"
      className="shrink-0 bg-amber-container border-b border-divider px-4 py-2 flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <ShieldAlert className="w-4 h-4 text-on-amber-container shrink-0" />
        <p className="text-[13px] text-on-amber-container truncate">
          Restricted Mode — {folder} is not trusted. Code execution and Cargo build scripts stay paused until you trust it.
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Button
          variant="outline"
          size="sm"
          onClick={onInspect}
          className="h-7 rounded-full bg-surface-panel border-divider text-on-surface hover:bg-surface-hover text-[11px]"
        >
          Inspect Files
        </Button>
        <Button
          size="sm"
          onClick={onTrust}
          className="h-7 rounded-full bg-primary text-on-primary hover:opacity-90 text-[11px]"
        >
          Trust Workspace
        </Button>
      </div>
    </div>
  );
}
