import { useEffect, useState } from "react";
import { useTransport } from "../context/transport-context";

/** Closing the window or quitting (⌘Q) always asks first; the host only closes after `quitApp`. */
export function useQuitGuard(save: () => Promise<boolean>) {
  const transport = useTransport();
  const [quitAsk, setQuitAsk] = useState(false);
  useEffect(() => {
    transport.setCloseHandler(() => setQuitAsk(true));
    return () => transport.setCloseHandler(null);
  }, [transport]);
  const quit = () => void transport.quitApp();
  // Quits once the notebook is written; a cancelled or failed save keeps the app open.
  const saveAndQuit = () =>
    void save().then((saved) => {
      if (saved) return transport.quitApp();
      setQuitAsk(false);
    });
  return { quitAsk, cancel: () => setQuitAsk(false), quit, saveAndQuit };
}
