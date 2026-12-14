// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { PoolStateDto } from "../ports";
import { PoolStatus } from "./PoolStatus";

afterEach(cleanup);

const pool = (rust: PoolStateDto["rust"]): PoolStateDto => ({ rust, attached: [], prewarm_enabled: true, timing: null });
const empty = { spawn_to_ready_ms: null, warmup_cell_ms: null, first_user_cell_ms: null, first_user_from_warm_slot: null };

describe("PoolStatus", () => {
  it.each([
    [{ state: "cold" }, "Cold"],
    [{ state: "warming" }, "Warming"],
    [{ state: "warm", warmed_at_ms: 1 }, "Warm"],
    [{ state: "disabled", reason: "preference" }, "Disabled"],
  ] as const)("shows the %j slot as %s", (rust, label) => {
    render(<PoolStatus pool={pool(rust)} timing={null} />);
    const badge = screen.getByTestId("pool-state-badge");
    expect(badge.textContent).toBe(label);
    expect(badge.dataset.state).toBe(rust.state);
  });

  it.each([
    ["preference", "turned off in Settings"],
    ["untrusted", "this folder is not trusted"],
    ["rust_missing", "Rust is not set up"],
  ] as const)("says why it is disabled (%s)", (reason, text) => {
    render(<PoolStatus pool={pool({ state: "disabled", reason })} timing={null} />);
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("shows a dash for what is not measured yet", () => {
    render(<PoolStatus pool={pool({ state: "cold" })} timing={empty} />);
    expect(screen.getByTestId("kernel-timing-first-user").textContent).toBe("—");
  });

  it("shows the timings and whether the first cell hit the warm slot", () => {
    render(
      <PoolStatus
        pool={pool({ state: "warm", warmed_at_ms: 1 })}
        timing={{ spawn_to_ready_ms: 2410.4, warmup_cell_ms: 660, first_user_cell_ms: 452.6, first_user_from_warm_slot: true }}
      />,
    );
    expect(screen.getByText("2410 ms")).toBeTruthy();
    expect(screen.getByText("660 ms")).toBeTruthy();
    expect(screen.getByTestId("kernel-timing-first-user").textContent).toBe("453 ms(warm slot)");
  });
});
