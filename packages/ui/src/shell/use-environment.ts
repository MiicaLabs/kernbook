import { useCallback, useEffect, useState, type RefObject } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { languageItems, useAutoConfigure } from "../hooks/use-auto-configure";
import { languageStatuses, type LanguageId } from "../lib/language-status";
import type { DoctorCheck, KernelDescriptor, NotebookDocument, RuntimeStatusSummary } from "../ports";
import { docLanguages } from "./notebook-helpers";

/**
 * What the machine and the open folder offer: the runtime status (trust, kernel), the Doctor checks, the discovered
 * kernels and Auto-Configure. Everything is read once at startup.
 */
export function useEnvironment({
  docRef,
  refreshFiles,
  openDoctor,
}: {
  docRef: RefObject<NotebookDocument | null>;
  refreshFiles: () => Promise<unknown>;
  openDoctor: () => void;
}) {
  const transport = useTransport();
  const [status, setStatus] = useState<RuntimeStatusSummary | null>(null);
  const [checks, setChecks] = useState<DoctorCheck[]>([]);
  // Null until the first discovery answers.
  const [kernels, setKernels] = useState<KernelDescriptor[] | null>(null);
  const [checking, setChecking] = useState(false);
  // The host decides per folder; Restricted Mode until it has said so.
  const trusted = status?.trusted ?? false;

  const refreshStatus = useCallback(
    () => transport.getRuntimeStatus().then(setStatus, () => setStatus(null)),
    [transport],
  );
  const refreshChecks = useCallback(() => {
    setChecking(true);
    transport
      .runDoctor()
      .then(setChecks, (err) => toast.error(String(err)))
      .finally(() => setChecking(false));
  }, [transport]);
  const refreshKernels = useCallback(
    () => transport.discoverKernels().then(setKernels, () => setKernels([])),
    [transport],
  );
  const recheckEnvironment = useCallback(() => {
    refreshChecks();
    void refreshKernels();
  }, [refreshChecks, refreshKernels]);

  // After Auto-Configure, re-run Doctor, the kernel status and the pool's Rust check, so every page shows the new state.
  const afterSetup = useCallback(() => {
    refreshChecks();
    void refreshKernels();
    void refreshStatus();
    void transport.triggerPostPaintPrewarm(docLanguages(docRef.current)).catch(() => {});
  }, [transport, refreshChecks, refreshKernels, refreshStatus, docRef]);
  const setup = useAutoConfigure(afterSetup);

  useEffect(() => {
    void refreshFiles();
    void refreshStatus();
    refreshChecks();
    void refreshKernels();
  }, [refreshFiles, refreshStatus, refreshChecks, refreshKernels]);

  // Configures one language, and opens Doctor where its steps and live log show; with nothing Auto-Configure
  // can run for it, Doctor still shows what is missing.
  const setUpLanguage = (id: LanguageId) => {
    // Each item keeps its own steps, shown on its own row; the cell and onboarding entry points chain by design.
    const items = languageItems(checks, id);
    if (items.length > 0) void setup.start(items);
    openDoctor();
  };
  // Onboarding keeps its own screen: the run's progress and log show on the language's row.
  const setUpLanguageInPlace = (id: LanguageId) => {
    const items = languageItems(checks, id);
    if (items.length > 0) void setup.start(items);
    else openDoctor();
  };
  const languages = languageStatuses({
    kernels,
    checks,
    checking,
    configuring: setup.run.running ? setup.run.language : null,
  });

  return {
    status,
    setStatus,
    trusted,
    refreshStatus,
    checks,
    checking,
    refreshChecks,
    kernels,
    refreshKernels,
    recheckEnvironment,
    setup,
    setUpLanguage,
    setUpLanguageInPlace,
    languages,
  };
}

export type Environment = ReturnType<typeof useEnvironment>;
