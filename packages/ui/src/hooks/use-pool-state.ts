import { useEffect, useState } from "react";
import { useTransport } from "../context/transport-context";
import type { KernelTimingReport, PoolStateDto } from "../ports";

/** The kernel pool's state and Rust start timings, read once and then followed through the host's events. */
export function usePoolState() {
  const transport = useTransport();
  const [pool, setPool] = useState<PoolStateDto | null>(null);
  const [timing, setTiming] = useState<KernelTimingReport | null>(null);

  useEffect(() => {
    const readTiming = () => transport.getKernelTiming().then(setTiming, () => {});
    transport.getPoolState().then(setPool, () => {});
    void readTiming();
    return transport.onPoolStateChanged((next) => {
      setPool(next);
      void readTiming();
    });
  }, [transport]);

  return { pool, timing: timing ?? pool?.timing ?? null };
}
