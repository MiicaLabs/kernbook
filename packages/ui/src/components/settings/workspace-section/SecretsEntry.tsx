import { KeyRound } from "lucide-react";
import { useI18n } from "../../../i18n";
import { Button } from "../../../kit";
import { useSettings } from "../kit";

/** Opens the secrets page, when the host provides one. */
export function SecretsEntry() {
  const { t } = useI18n();
  const { onOpenSecrets } = useSettings();
  return onOpenSecrets ? (
    <Button variant="surface" onClick={onOpenSecrets} size="pill" className="w-fit shrink-0">
      <KeyRound aria-hidden className="size-3.5" />
      {t("settings.secrets.open")}
    </Button>
  ) : null;
}
