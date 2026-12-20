import { StrictMode, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { createRoot } from "react-dom/client";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/fira-code/400.css";
import "./index.css";
import { KernbookApp, installProductionGuards, mockTransport } from "@kernbook/ui";
import { tauriTransport } from "./tauri-adapter";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

installProductionGuards();

/** The host keeps the window hidden until the app's first frame has committed, so it never shows blank. */
function RevealWindow() {
  useEffect(() => {
    if (isTauri) invoke("cmd_reveal_window").catch(() => {});
  }, []);
  return null;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <KernbookApp transport={isTauri ? tauriTransport : mockTransport} />
    <RevealWindow />
  </StrictMode>,
);
