import type { ReactElement } from "react";
import { Kbd } from "../primitives/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "../primitives/tooltip";

/** The themed tooltip of a title bar button: its name and shortcut, under the button. */
export function ShortcutTip({ label, keys, children }: { label: string; keys: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="bottom">
        {label}
        <Kbd>{keys}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}
