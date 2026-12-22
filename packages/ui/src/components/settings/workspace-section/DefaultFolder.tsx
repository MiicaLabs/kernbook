import { Folder } from "lucide-react";
import { useI18n } from "../../../i18n";
import { Button } from "../../../kit";
import { InsetRow, useSettings } from "../kit";

/** Where new workspaces are created, with the button that picks another folder. */
export function DefaultFolder() {
  const { t } = useI18n();
  const { defaultFolder, onChooseFolder } = useSettings();
  return (
    <InsetRow
      icon={<Folder />}
      action={
        <Button variant="surface" onClick={onChooseFolder} size="pill" className="w-fit shrink-0">
          {t("settings.change")}
        </Button>
      }
    >
      <code className="block truncate type-label text-on-surface" title={defaultFolder}>
        {defaultFolder}
      </code>
    </InsetRow>
  );
}
