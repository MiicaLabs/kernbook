import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useI18n } from "../i18n";

/** A secret changed while a kernel runs: it keeps the old environment until it restarts. */
export function useKernelSecrets(
  kernelReady: boolean | undefined,
  refreshStatus: () => Promise<unknown>,
  refreshVariables: () => Promise<unknown>,
) {
  const transport = useTransport();
  const { t } = useI18n();
  const [secretsStale, setSecretsStale] = useState(false);
  const [restarting, setRestarting] = useState(false);
  useEffect(() => {
    if (!kernelReady) setSecretsStale(false);
  }, [kernelReady]);

  const restartKernelForSecrets = useCallback(() => {
    setRestarting(true);
    return transport
      .restartKernel()
      .then(
        () => {
          setSecretsStale(false);
          toast.success(t("app.kernelRestarted"));
          return Promise.all([refreshStatus(), refreshVariables()]);
        },
        (err) => toast.error(String(err)),
      )
      .finally(() => setRestarting(false));
  }, [transport, refreshStatus, refreshVariables]);

  // A kernel started or restarted now has the current secrets; a stopped one has none.
  const kernelChanged = () => {
    setSecretsStale(false);
    void refreshStatus();
    void refreshVariables();
  };

  return {
    stale: secretsStale && !!kernelReady,
    restarting,
    onChange: () => setSecretsStale(!!kernelReady),
    onRestartKernel: restartKernelForSecrets,
    kernelChanged,
  };
}

export type KernelSecrets = ReturnType<typeof useKernelSecrets>;
