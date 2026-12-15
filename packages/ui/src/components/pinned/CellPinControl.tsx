import { Pin, PinOff } from "lucide-react";
import type { PinMode } from "../../ports";
import { Button } from "../../primitives/button";

const MODES: { mode: PinMode; label: string; hint: string }[] = [
  { mode: "shortcut", label: "Shortcut", hint: "Runs in the notebook kernel and keeps its variables" },
  { mode: "background", label: "Background", hint: "Runs in its own process, for servers and watchers" },
];

/** Pin toggle of a cell header, with the Shortcut / Background choice once the cell is pinned. */
export function CellPinControl({
  pin,
  running,
  allowBackground = true,
  onChange,
}: {
  pin: PinMode | null;
  /** The cell is executing in the kernel; the pin cannot change meanwhile. */
  running: boolean;
  /** SQL cells have no standalone process to run in. */
  allowBackground?: boolean;
  onChange: (pin: PinMode | null) => void;
}) {
  return (
    <div className="inline-flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        disabled={running}
        aria-pressed={pin !== null}
        aria-label={pin ? "Unpin cell" : "Pin cell"}
        data-testid="cell-pin-toggle"
        onClick={() => onChange(pin ? null : "shortcut")}
        className="w-6 h-6 rounded-full text-on-surface-muted hover:text-on-surface hover:bg-surface-hover disabled:opacity-40"
      >
        {pin ? <Pin className="w-3.5 h-3.5 text-primary" /> : <PinOff className="w-3.5 h-3.5" />}
      </Button>
      {pin && (
        <div role="group" aria-label="Pin mode" data-testid="cell-pin-mode" className="inline-flex rounded-full border border-divider p-0.5">
          {MODES.filter((m) => allowBackground || m.mode === "shortcut").map(({ mode, label, hint }) => (
            <Button
              key={mode}
              variant="ghost"
              size="xs"
              disabled={running}
              aria-pressed={pin === mode}
              title={hint}
              data-testid={`cell-pin-mode-${mode}`}
              onClick={() => pin !== mode && onChange(mode)}
              className={`h-5 rounded-full px-2 text-[11px] ${
                pin === mode ? "bg-primary-container text-on-primary-container" : "text-on-surface-variant"
              }`}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
