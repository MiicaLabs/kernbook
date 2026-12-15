// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockTransport } from "../context/transport-context";
import { PREWARM_DELAY_MS, schedulePostPaintPrewarm } from "./bootstrap";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("post-paint pre-warm", () => {
  it("waits 1.5 s, then sends the languages the notebook holds by then", () => {
    const trigger = vi.fn().mockResolvedValue(undefined);
    let languages = ["python"];
    schedulePostPaintPrewarm({ ...mockTransport, triggerPostPaintPrewarm: trigger }, () => languages);
    vi.advanceTimersByTime(PREWARM_DELAY_MS - 1);
    expect(trigger).not.toHaveBeenCalled();
    languages = ["rust", "sql"];
    vi.advanceTimersByTime(1);
    expect(PREWARM_DELAY_MS).toBe(1500);
    expect(trigger).toHaveBeenCalledExactlyOnceWith(["rust", "sql"]);
  });

  it("does nothing once cancelled", () => {
    const trigger = vi.fn().mockResolvedValue(undefined);
    const cancel = schedulePostPaintPrewarm({ ...mockTransport, triggerPostPaintPrewarm: trigger }, () => []);
    cancel();
    vi.advanceTimersByTime(5000);
    expect(trigger).not.toHaveBeenCalled();
  });

  it("swallows a refusal from the host", async () => {
    const trigger = vi.fn().mockRejectedValue("boom");
    schedulePostPaintPrewarm({ ...mockTransport, triggerPostPaintPrewarm: trigger }, () => []);
    vi.advanceTimersByTime(PREWARM_DELAY_MS);
    await vi.runAllTimersAsync();
    expect(trigger).toHaveBeenCalledOnce();
  });
});
