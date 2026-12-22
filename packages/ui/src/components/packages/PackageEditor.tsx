import { Check, ChevronRight, CornerDownLeft } from "lucide-react";
import { useState } from "react";
import { useI18n } from "../../i18n";
import { parseSpec, specText } from "../../lib/dependencies";
import { cn } from "../../lib/utils";
import type { Dependency, DependencyLanguage } from "../../ports";
import { Button } from "../../kit";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../../primitives/collapsible";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "../../primitives/input-group";
import { InstallPreview } from "./InstallPreview";
import { LanguagePicker } from "./LanguagePicker";
import { OptionFields } from "./OptionFields";
import { hasOptions, hasOptionSet, optionsOf, toDependency, type Options } from "./options";

/**
 * The add field: a language picker, then `name@version` and Enter. The options of the language fold below it.
 * With `initial` it edits that entry instead, and offers Cancel.
 */
export function PackageEditor({
  initial,
  defaultLanguage,
  disabled = false,
  onSubmit,
  onCancel,
}: {
  initial?: Dependency;
  defaultLanguage: DependencyLanguage;
  disabled?: boolean;
  onSubmit: (dependency: Dependency) => void;
  onCancel?: () => void;
}) {
  const { t } = useI18n();
  // Follows the cell being edited until the user picks a language; a picked one stays for the next package.
  const [picked, setPicked] = useState<DependencyLanguage | null>(initial?.language ?? null);
  const language = picked ?? defaultLanguage;
  const [text, setText] = useState(initial ? specText(initial) : "");
  const [options, setOptions] = useState<Options>(() => optionsOf(initial));
  const [showOptions, setShowOptions] = useState(!!initial && hasOptionSet(initial));
  const empty = parseSpec(language, text).name === "";
  const submit = () => {
    if (empty || disabled) return;
    onSubmit(toDependency(language, text, options));
    if (!initial) {
      setText("");
      setOptions(optionsOf());
      setShowOptions(false);
    }
  };
  return (
    <form
      data-testid={initial ? "package-edit-form" : "package-form"}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex flex-col"
    >
      <InputGroup className={cn("h-8 rounded-md border-divider bg-surface-card", disabled && "opacity-60")}>
        <InputGroupAddon align="inline-start" className="pl-1">
          <LanguagePicker language={language} disabled={disabled} onPick={setPicked} />
        </InputGroupAddon>
        <InputGroupInput
          data-testid="package-input"
          aria-label={t("packages.inputLabel")}
          placeholder={t(`packages.placeholder.${language}`)}
          autoFocus={!!initial}
          disabled={disabled}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onCancel?.()}
          className="font-mono type-label placeholder:font-sans"
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            type="submit"
            size="icon-xs"
            // `aria-disabled`, not `disabled`: a disabled child would fade the whole input group.
            aria-disabled={empty || disabled}
            data-testid="package-submit"
            className="aria-disabled:pointer-events-none aria-disabled:opacity-40"
            aria-label={initial ? t("packages.save") : t("packages.add")}
          >
            {initial ? <Check aria-hidden /> : <CornerDownLeft aria-hidden />}
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>

      <div className="flex items-center justify-between gap-2">
        {hasOptions(language) && !disabled ? (
          <Collapsible open={showOptions} onOpenChange={setShowOptions} className="min-w-0 flex-1">
            <CollapsibleTrigger
              data-testid="package-options-toggle"
              render={<Button variant="ghost" size="xs" className="-ml-1 mt-1 h-6 gap-1 px-1 type-caption font-normal text-on-surface-muted" />}
            >
              <ChevronRight aria-hidden className={cn("size-3 transition-transform", showOptions && "rotate-90")} />
              {t("packages.options")}
            </CollapsibleTrigger>
            <CollapsibleContent className="flex flex-col gap-3">
              <OptionFields language={language} options={options} onChange={setOptions} />
              <InstallPreview language={language} text={text} options={options} />
            </CollapsibleContent>
          </Collapsible>
        ) : (
          <span />
        )}
        {onCancel && (
          <Button type="button" variant="ghost" size="xs" onClick={onCancel} className="mt-1 h-6 self-start type-caption text-on-surface-variant">
            {t("common.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}
