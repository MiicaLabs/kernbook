import { useEffect, useId, useRef, useState } from "react";
import { Input } from "../../../primitives/input";

/** A single-line name editor used for rename and create; Enter commits, Escape or blur cancels. */
export function NameInput({
  initial,
  label,
  placeholder,
  testId,
  problem,
  onCommit,
  onCancel,
}: {
  initial: string;
  label: string;
  placeholder?: string;
  testId?: string;
  /** Why the typed name cannot be used, or null when it can. */
  problem: (name: string) => string | null;
  onCommit: (name: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  const errorId = useId();
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const error = value.trim() === "" ? null : problem(value);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <Input
        ref={ref}
        data-testid={testId}
        aria-label={label}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={onCancel}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onCancel();
          if (e.key === "Enter" && value.trim() !== "" && !error) onCommit(value.trim());
        }}
        className="h-6 min-w-0 rounded-md px-1.5 type-body placeholder:text-on-surface-muted"
      />
      {error && (
        <p id={errorId} data-testid="tree-name-error" aria-live="polite" className="px-1.5 type-caption leading-snug text-error">
          {error}
        </p>
      )}
    </div>
  );
}
