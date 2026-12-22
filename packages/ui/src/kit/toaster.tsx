import type { ComponentProps } from "react";
import { Toaster as PrimitiveToaster } from "../primitives/sonner";

/*
 * Sonner's own stylesheet is not in a Tailwind layer, so it outranks utilities: every class here is `!important`.
 * The shadcn primitive is never edited; these options replace its `toastOptions`.
 */

/** One card for every toast: card surface, overlay shadow, a round icon chip, title and description on the type scale. */
const BASE = {
  toast:
    "cn-toast items-start! gap-3! rounded-xl! bg-surface-card! py-3! pr-4! pl-3! text-on-surface! shadow-overlay!",
  // `toast()` without a kind lands here; the kinds below each carry their own border tint.
  default: "border-divider!",
  icon: "m-0! size-7! justify-center! rounded-full! bg-surface-inset! text-on-surface-variant! [&_svg]:m-0!",
  content: "gap-0.5! pt-1",
  title: "type-body! font-medium! text-on-surface!",
  description: "type-caption! text-on-surface-variant!",
  actionButton: "rounded-full! bg-primary! px-3! type-caption! font-medium! text-primary-foreground!",
  cancelButton: "rounded-full! bg-surface-inset! px-3! type-caption! text-on-surface-variant!",
};

/** The kind of a toast shows in its icon chip, a tinted border and a faint wash from the top-left corner. */
const TONES = {
  success:
    "border-emerald/30! bg-linear-to-br! from-emerald-container/70! via-surface-card! via-40%! to-surface-card! [&_[data-icon]]:bg-emerald-container! [&_[data-icon]]:text-on-emerald-container!",
  error:
    "border-error/30! bg-linear-to-br! from-error-container/70! via-surface-card! via-40%! to-surface-card! [&_[data-icon]]:bg-error-container! [&_[data-icon]]:text-on-error-container!",
  warning:
    "border-amber/30! bg-linear-to-br! from-amber-container/70! via-surface-card! via-40%! to-surface-card! [&_[data-icon]]:bg-amber-container! [&_[data-icon]]:text-on-amber-container!",
  info: "border-sky/30! bg-linear-to-br! from-sky-container/70! via-surface-card! via-40%! to-surface-card! [&_[data-icon]]:bg-sky-container! [&_[data-icon]]:text-on-sky-container!",
  loading:
    "border-divider! [&_[data-icon]]:bg-primary-container! [&_[data-icon]]:text-on-primary-container!",
};

/** The app's toaster: the shadcn one, with a look per kind of message (success, error, warning, info, loading). */
export function Toaster(props: ComponentProps<typeof PrimitiveToaster>) {
  return <PrimitiveToaster gap={10} toastOptions={{ classNames: { ...BASE, ...TONES } }} {...props} />;
}
