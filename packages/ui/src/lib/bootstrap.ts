import type { KernbookTransport } from "../ports";

/** How long the UI has been up before the kernel pool starts warming, so the first paint is never competing with it. */
export const PREWARM_DELAY_MS = 1500;

/**
 * Asks the host to pre-warm kernels once the UI has been mounted for `PREWARM_DELAY_MS`.
 * `languages` is read when the timer fires, so it reflects the notebook open by then. Returns the function that cancels it.
 */
export function schedulePostPaintPrewarm(transport: KernbookTransport, languages: () => string[]) {
  const timer = window.setTimeout(
    // Pre-warming is only an optimisation: a refusal changes nothing the user sees.
    () => void transport.triggerPostPaintPrewarm(languages()).catch(() => {}),
    PREWARM_DELAY_MS,
  );
  return () => window.clearTimeout(timer);
}
