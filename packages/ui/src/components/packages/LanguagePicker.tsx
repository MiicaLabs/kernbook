import { ChevronDown } from "lucide-react";
import { useI18n } from "../../i18n";
import { DEPENDENCY_LANGUAGES } from "../../lib/dependencies";
import type { DependencyLanguage } from "../../ports";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../../primitives/dropdown-menu";
import { InputGroupButton } from "../../primitives/input-group";
import { LanguageGlyph } from "../LanguageGlyph";

/** The language menu at the start of the add field. */
export function LanguagePicker({
  language,
  disabled,
  onPick,
}: {
  language: DependencyLanguage;
  disabled: boolean;
  onPick: (language: DependencyLanguage) => void;
}) {
  const { t } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <InputGroupButton
            size="xs"
            data-testid="package-language"
            aria-label={t("packages.languageOf", { language: t(`lang.${language}`) })}
            className="h-6 gap-1 px-1.5 text-on-surface"
          />
        }
      >
        <LanguageGlyph language={language} size={14} />
        <ChevronDown aria-hidden className="size-3 text-on-surface-muted" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-40">
        <DropdownMenuRadioGroup
          value={language}
          onValueChange={(next) => {
            const chosen = DEPENDENCY_LANGUAGES.find((l) => l === next);
            if (chosen) onPick(chosen);
          }}
        >
          {DEPENDENCY_LANGUAGES.map((l) => (
            <DropdownMenuRadioItem key={l} value={l} closeOnClick data-testid={`package-language-${l}`} className="gap-2 type-body">
              <LanguageGlyph language={l} size={14} />
              {t(`lang.${l}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
