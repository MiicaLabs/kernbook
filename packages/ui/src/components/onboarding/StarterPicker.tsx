import { BookOpen, FilePlus2, Server } from "lucide-react";
import { useI18n, type TranslationKey } from "../../i18n";
import type { StarterTemplate } from "../../ports";
import { ChoiceCard } from "./cards";

const TEMPLATES: { id: StarterTemplate; title: TranslationKey; description: TranslationKey; icon: typeof BookOpen; file: string }[] = [
  { id: "welcome", title: "onboarding.starter.welcome", description: "onboarding.starter.welcomeDesc", icon: BookOpen, file: "welcome.md" },
  { id: "runbook", title: "onboarding.starter.runbook", description: "onboarding.starter.runbookDesc", icon: Server, file: "runbook.md" },
  { id: "blank", title: "onboarding.starter.blank", description: "onboarding.starter.blankDesc", icon: FilePlus2, file: "untitled.md" },
];

/** Step 5: the notebook kernbook creates and opens once onboarding ends. */
export function StarterPicker({
  template,
  onTemplate,
  paletteShortcut,
}: {
  template: StarterTemplate;
  onTemplate: (template: StarterTemplate) => void;
  paletteShortcut: string;
}) {
  const { t } = useI18n();
  return (
    <div className="m-auto flex w-full max-w-[460px] flex-col gap-4">
      <div role="radiogroup" aria-label={t("onboarding.starter.label")} className="flex flex-col gap-3">
        {TEMPLATES.map(({ id, title, description, icon: Icon, file }) => (
          <ChoiceCard
            key={id}
            selected={template === id}
            onSelect={() => onTemplate(id)}
            icon={<Icon className="size-[18px]" />}
            title={t(title)}
            description={t(description)}
          >
            <span className="w-fit rounded-md bg-surface-inset px-2 py-0.5 font-mono type-caption text-on-surface-muted">{file}</span>
          </ChoiceCard>
        ))}
      </div>
      <p className="mx-auto flex w-fit items-center gap-1.5 rounded-full border border-divider bg-surface-inset px-3 py-1.5 type-label text-on-surface-variant">
        {t("onboarding.starter.tip", { key: paletteShortcut })}
      </p>
    </div>
  );
}
