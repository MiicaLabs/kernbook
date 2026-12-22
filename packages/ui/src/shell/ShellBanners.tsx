import type { ComponentProps } from "react";
import { DraftNotice } from "../components/DraftNotice";
import { RestrictedBanner } from "../components/RestrictedBanner";
import { UpdateBanner } from "../components/updates/UpdateBanner";
import { useTransport } from "../context/transport-context";
import { currentPlatform } from "../lib/platform";

type Update = ComponentProps<typeof UpdateBanner>["update"];

/** The banners under the title bar: an available update, Restricted Mode, and the unsaved-draft notice. */
export function ShellBanners({
  update,
  dismissedUpdate,
  onDismissUpdate,
  restrictedFolder,
  onInspectFiles,
  onTrust,
  draftFolder,
  onChooseFolder,
}: {
  update: Update | null | undefined;
  dismissedUpdate: ComponentProps<typeof UpdateBanner>["dismissedVersion"];
  onDismissUpdate: ComponentProps<typeof UpdateBanner>["onDismiss"];
  /** The open folder while it is not trusted; trust applies to a folder, so with none open there is no banner. */
  restrictedFolder: string | null;
  onInspectFiles: () => void;
  onTrust: () => void;
  /** The default folder while an unsaved draft is shown, else null. */
  draftFolder: string | null;
  onChooseFolder: () => void;
}) {
  const transport = useTransport();
  return (
    <>
      {update && (
        <UpdateBanner
          update={update}
          platform={currentPlatform()}
          dismissedVersion={dismissedUpdate}
          onDismiss={onDismissUpdate}
          onOpenUrl={(url) => void transport.openExternalUrl(url)}
        />
      )}
      {restrictedFolder !== null && (
        <RestrictedBanner folder={restrictedFolder} onInspect={onInspectFiles} onTrust={onTrust} />
      )}
      {draftFolder !== null && <DraftNotice folder={draftFolder} onChooseFolder={onChooseFolder} />}
    </>
  );
}
