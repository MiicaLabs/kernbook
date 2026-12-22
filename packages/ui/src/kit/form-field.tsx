import type { ReactNode } from "react";
import { Field, FieldDescription, FieldLabel } from "../primitives/field";

/**
 * One form control with its label, the tool's own term in small type when the label paraphrases it, and a line of
 * help. The control is passed as children and must carry `id` = `htmlFor`.
 */
export function FormField({
  htmlFor,
  label,
  term,
  help,
  orientation = "vertical",
  children,
}: {
  htmlFor: string;
  label: ReactNode;
  term?: string;
  help?: ReactNode;
  orientation?: "vertical" | "horizontal";
  children: ReactNode;
}) {
  const labelRow = (
    <div className="flex min-w-0 items-baseline gap-1.5">
      <FieldLabel htmlFor={htmlFor} className="type-label">
        {label}
      </FieldLabel>
      {term && (
        <span aria-hidden className="font-mono type-micro text-on-surface-muted">
          {term}
        </span>
      )}
    </div>
  );
  const helpLine = help && (
    <FieldDescription id={`${htmlFor}-help`} className="type-caption">
      {help}
    </FieldDescription>
  );
  if (orientation === "horizontal") {
    return (
      <Field className="gap-1">
        <div className="flex items-center justify-between gap-2">
          {labelRow}
          {children}
        </div>
        {helpLine}
      </Field>
    );
  }
  return (
    <Field className="gap-1">
      {labelRow}
      {children}
      {helpLine}
    </Field>
  );
}
