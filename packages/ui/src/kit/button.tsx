import type { ComponentProps } from "react";
import { cn } from "../lib/utils";
import { Button as PrimitiveButton } from "../primitives/button";

type PrimitiveProps = ComponentProps<typeof PrimitiveButton>;
type PrimitiveVariant = NonNullable<PrimitiveProps["variant"]>;
type PrimitiveSize = NonNullable<PrimitiveProps["size"]>;

/**
 * Kernbook's own looks, drawn over the closest shadcn variant. The shadcn primitive is never edited: these classes
 * are merged after its own, so they win where they overlap.
 */
const KIT_VARIANTS = {
  /** A bordered control on the card surface: page, banner and form actions. */
  surface: {
    base: "outline",
    className:
      "border-divider bg-surface-card font-normal text-on-surface hover:bg-surface-hover aria-expanded:bg-surface-hover dark:border-divider dark:bg-surface-card dark:hover:bg-surface-hover",
  },
  /** The same control on the panel surface: banners and the cell insert bar. */
  "surface-panel": {
    base: "outline",
    className:
      "border-divider bg-surface-panel font-normal text-on-surface hover:bg-surface-hover aria-expanded:bg-surface-hover dark:border-divider dark:bg-surface-panel dark:hover:bg-surface-hover",
  },
  /** The same control on the inset surface: rows of a list, the title bar. */
  "surface-inset": {
    base: "outline",
    className:
      "border-divider bg-surface-inset font-normal text-on-surface hover:bg-surface-hover aria-expanded:bg-surface-hover dark:border-divider dark:bg-surface-inset dark:hover:bg-surface-hover",
  },
  /** A borderless control that stays in the background until hovered: toolbars, the status bar, list rows. */
  quiet: {
    base: "ghost",
    className:
      "font-normal text-on-surface-variant hover:bg-surface-hover hover:text-on-surface aria-expanded:bg-surface-hover aria-expanded:text-on-surface dark:hover:bg-surface-hover",
  },
} as const satisfies Record<string, { base: PrimitiveVariant; className: string }>;

/** Rounded controls sized on the type scale. */
const KIT_SIZES = {
  chip: "h-5 gap-1.5 rounded-full px-2 type-caption [&_svg:not([class*='size-'])]:size-3",
  "pill-xs": "h-6 gap-1 rounded-full px-2.5 type-caption [&_svg:not([class*='size-'])]:size-3",
  "pill-sm": "h-7 gap-1 rounded-full px-3 type-caption [&_svg:not([class*='size-'])]:size-3.5",
  /** Title bar and toolbar pills: the pill-sm height with label-sized text. */
  toolbar: "h-7 gap-1.5 rounded-full px-3 type-label [&_svg:not([class*='size-'])]:size-3.5",
  pill: "h-8 gap-1.5 rounded-full px-3.5 type-label [&_svg:not([class*='size-'])]:size-3.5",
  "pill-lg": "h-9 gap-2 rounded-full px-4 type-body",
  "pill-xl": "h-10 gap-2 rounded-full px-6 type-body-lg",
  /** A square toolbar icon button with small corners: the title bar's panel and theme toggles. */
  "icon-toolbar": "size-7 rounded-sm [&_svg:not([class*='size-'])]:size-4",
  "icon-chip": "size-5 rounded-full [&_svg:not([class*='size-'])]:size-3",
} as const;

export type ButtonVariant = PrimitiveVariant | keyof typeof KIT_VARIANTS;
export type ButtonSize = PrimitiveSize | keyof typeof KIT_SIZES;

export type ButtonProps = Omit<PrimitiveProps, "variant" | "size"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

const isKitVariant = (v: ButtonVariant): v is keyof typeof KIT_VARIANTS => v in KIT_VARIANTS;
const isKitSize = (s: ButtonSize): s is keyof typeof KIT_SIZES => s in KIT_SIZES;

/** The app's button: every shadcn variant and size, plus Kernbook's `surface`/`quiet` looks and pill sizes. */
export function Button({ variant = "default", size = "default", className, ...props }: ButtonProps) {
  return (
    <PrimitiveButton
      variant={isKitVariant(variant) ? KIT_VARIANTS[variant].base : variant}
      size={isKitSize(size) ? "default" : size}
      className={cn(isKitVariant(variant) && KIT_VARIANTS[variant].className, isKitSize(size) && KIT_SIZES[size], className)}
      {...props}
    />
  );
}

/** The classes of a kit button, for a trigger rendered by another component (`render={<Button … />}` cannot always be used). */
export function kitButtonClass(variant: ButtonVariant, size: ButtonSize) {
  return cn(isKitVariant(variant) && KIT_VARIANTS[variant].className, isKitSize(size) && KIT_SIZES[size]);
}
