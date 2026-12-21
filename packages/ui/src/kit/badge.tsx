import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/utils";
import { Badge as PrimitiveBadge } from "../primitives/badge";

type PrimitiveProps = ComponentProps<typeof PrimitiveBadge>;
type PrimitiveVariant = NonNullable<PrimitiveProps["variant"]>;

/** Kernbook's badge looks, merged after the shadcn badge's own classes; the primitive is never edited. */
const kitBadge = cva("", {
  variants: {
    look: {
      none: "",
      /** A tinted pill whose colour comes from `tone`. */
      soft: "rounded-full border-transparent font-normal",
      /** A code-like tag on the inset surface: variable types, commit ids, file names. */
      tag: "border-divider bg-surface-inset font-mono font-normal text-on-surface-variant",
    },
    tone: {
      neutral: "",
      primary: "",
      success: "",
      warning: "",
      danger: "",
      info: "",
    },
    size: {
      default: "",
      /** Caption-sized and tight, for lists and headers. */
      sm: "h-auto px-1.5 py-0 type-caption",
      /** Caption-sized with room, for page headers and banners. */
      md: "h-5.5 gap-1.5 px-2.5 type-caption",
      /** Label-sized, for onboarding and settings statuses. */
      lg: "h-5.5 gap-1.5 px-2.5 type-label",
    },
  },
  compoundVariants: [
    { look: "soft", tone: "neutral", className: "bg-surface-inset text-on-surface-variant" },
    { look: "soft", tone: "primary", className: "bg-primary-container text-on-primary-container" },
    { look: "soft", tone: "success", className: "bg-emerald-container text-on-emerald-container" },
    { look: "soft", tone: "warning", className: "bg-amber-container text-on-amber-container" },
    { look: "soft", tone: "danger", className: "bg-error-container text-on-error-container" },
    { look: "soft", tone: "info", className: "bg-sky-container text-on-sky-container" },
  ],
  defaultVariants: { look: "none", tone: "neutral", size: "default" },
});

export type BadgeVariant = PrimitiveVariant | "soft" | "tag";
export type BadgeTone = NonNullable<VariantProps<typeof kitBadge>["tone"]>;

export type BadgeProps = Omit<PrimitiveProps, "variant"> & {
  variant?: BadgeVariant;
  tone?: BadgeTone;
  size?: VariantProps<typeof kitBadge>["size"];
};

/** The app's badge: every shadcn variant, plus `soft` (with a `tone`) and `tag`, in three sizes. */
export function Badge({ variant = "default", tone, size, className, ...props }: BadgeProps) {
  const kit = variant === "soft" || variant === "tag";
  return (
    <PrimitiveBadge
      variant={kit ? "outline" : variant}
      className={cn(kitBadge({ look: kit ? variant : "none", tone, size }), className)}
      {...props}
    />
  );
}
