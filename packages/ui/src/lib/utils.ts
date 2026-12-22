import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/** The type scale of `styles/tokens.css`: one `type-*` utility per step. */
export const TYPE_SCALE = [
  "micro",
  "caption",
  "overline",
  "label",
  "body",
  "body-lg",
  "lead",
  "title",
  "title-lg",
  "heading",
  "page-title",
  "display",
  "prose",
  "code",
  "log",
  "code-display",
] as const;

// `type-*` sets the font size, so a later one replaces a primitive's `text-sm` instead of fighting it in the cascade.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ type: [...TYPE_SCALE] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
