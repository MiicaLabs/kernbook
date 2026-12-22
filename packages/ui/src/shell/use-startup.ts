import { useEffect, useState, type RefObject } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { schedulePostPaintPrewarm } from "../lib/bootstrap";
import type { NotebookDocument, OpenedNotebook, RuntimeStatusSummary } from "../ports";
import { docLanguages, type ActiveRoute } from "./notebook-helpers";

/**
 * Startup: nothing is drawn until the host has answered. The notebook left open at the last quit is reopened, and a
 * first launch with no folder goes to the setup screen, without either flashing the wrong screen first. Also owns the
 * default folder for drafts and whether Home's starter notebook exists.
 */
export function useStartup({
  route,
  setRoute,
  setStatus,
  showOpened,
  docRef,
}: {
  route: ActiveRoute;
  setRoute: (route: ActiveRoute) => void;
  setStatus: (status: RuntimeStatusSummary) => void;
  showOpened: (opened: OpenedNotebook) => void;
  docRef: RefObject<NotebookDocument | null>;
}) {
  const transport = useTransport();
  const [booted, setBooted] = useState(false);
  const [defaultFolder, setDefaultFolder] = useState("");
  useEffect(() => {
    transport.getDefaultFolder().then(setDefaultFolder, () => {});
  }, [transport]);
  // Home offers to open `welcome.md` or to create it: it asks again whenever Home shows or the folder changes.
  const [starterExists, setStarterExists] = useState<boolean>();
  useEffect(() => {
    if (route === "welcome") transport.starterExists().then(setStarterExists, () => {});
  }, [transport, route, defaultFolder]);
  const chooseDefaultFolder = () =>
    transport.chooseDefaultFolder().then(
      (picked) => {
        if (picked) setDefaultFolder(picked.path);
        return picked;
      },
      (err) => {
        toast.error(String(err));
        return null;
      },
    );
  useEffect(() => {
    const answer = <T,>(task: Promise<T>) => task.then((value) => value, () => undefined);
    void Promise.all([
      answer(transport.getRuntimeStatus()),
      answer(transport.getOnboardingCompleted()),
      answer(transport.restoreSession()),
    ]).then(([first, completed, restored]) => {
      if (first) setStatus(first);
      if (restored) showOpened(restored);
      else if (first && !first.workspace_dir && completed === false) setRoute("onboarding");
      setBooted(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once at startup
  }, [transport]);

  // The pre-warm waits until the UI is up, so it never competes with the first paint.
  useEffect(() => {
    if (!booted) return;
    return schedulePostPaintPrewarm(transport, () => docLanguages(docRef.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the ref never changes
  }, [transport, booted]);

  return { booted, defaultFolder, chooseDefaultFolder, starterExists };
}

export type Startup = ReturnType<typeof useStartup>;
