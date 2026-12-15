import { afterEach, describe, expect, it } from "vitest";
import { applyTaskEvent, clearTask, getTask, LOG_LIMIT, resetTasks, taskKey } from "./pinnedStore";

const key = taskKey("/nb/a.md", "c1");
afterEach(resetTasks);

describe("pinnedStore", () => {
  it("starts stopped and keys tasks by notebook and cell", () => {
    expect(getTask(key).state).toEqual({ state: "stopped" });
    expect(key).toBe("/nb/a.md::c1");
  });

  it("follows the state transitions and merges ports from the running state and detections", () => {
    applyTaskEvent(key, { type: "state_changed", state: { state: "building" } });
    expect(getTask(key).state.state).toBe("building");
    applyTaskEvent(key, { type: "state_changed", state: { state: "running", pid: 1, ports: [8080], started_at_ms: 0 } });
    applyTaskEvent(key, { type: "port_detected", port: 3000 });
    applyTaskEvent(key, { type: "port_detected", port: 3000 });
    expect(getTask(key).ports).toEqual([3000, 8080]);
    applyTaskEvent(key, { type: "state_changed", state: { state: "stopped" } });
    expect(getTask(key).ports).toEqual([]);
  });

  it("ignores ports outside 1-65535 and non-integers", () => {
    for (const port of [0, 65536, -1, 80.5, Number.NaN]) applyTaskEvent(key, { type: "port_detected", port });
    expect(getTask(key).ports).toEqual([]);
    applyTaskEvent(key, { type: "port_detected", port: 65535 });
    expect(getTask(key).ports).toEqual([65535]);
  });

  it("keeps the last 500 log lines", () => {
    const lines = Array.from({ length: LOG_LIMIT + 50 }, (_, i) => ({ stream: "stdout" as const, text: `l${i}` }));
    applyTaskEvent(key, { type: "log_batch", lines });
    const { logs } = getTask(key);
    expect(logs).toHaveLength(LOG_LIMIT);
    expect(logs[0].text).toBe("l50");
    expect(logs.at(-1)?.text).toBe(`l${LOG_LIMIT + 49}`);
  });

  it("treats a clean exit as stopped and a crash as failed", () => {
    applyTaskEvent(key, { type: "exited", code: 0 });
    expect(getTask(key).state.state).toBe("stopped");
    applyTaskEvent(key, { type: "exited", code: 2 });
    expect(getTask(key).state).toEqual({ state: "failed", message: "Exited with code 2" });
  });

  it("replaces snapshots instead of mutating them, and clears a task", () => {
    const before = getTask(key);
    applyTaskEvent(key, { type: "log_batch", lines: [{ stream: "stderr", text: "x" }] });
    expect(getTask(key)).not.toBe(before);
    expect(before.logs).toHaveLength(0);
    clearTask(key);
    expect(getTask(key).logs).toHaveLength(0);
  });
});
