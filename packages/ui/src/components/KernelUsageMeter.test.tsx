// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockTransport, TransportProvider } from "../context/transport-context";
import { KernelUsageMeter } from "./KernelUsageMeter";

afterEach(cleanup);

const show = (running: boolean, kernelUsage = vi.fn().mockResolvedValue({ rss_bytes: 412 * 1024 ** 2, cpu_percent: 3.4 })) => {
  render(
    <TransportProvider transport={{ ...mockTransport, kernelUsage }}>
      <KernelUsageMeter running={running} />
    </TransportProvider>,
  );
  return kernelUsage;
};

describe("KernelUsageMeter", () => {
  it("shows the running kernel's memory and CPU", async () => {
    show(true);
    expect((await screen.findByTestId("kernel-usage")).textContent).toBe("RAM 412 MB·CPU 3%");
  });

  it("asks nothing and shows nothing without a kernel", () => {
    const kernelUsage = show(false);
    expect(kernelUsage).not.toHaveBeenCalled();
    expect(screen.queryByTestId("kernel-usage")).toBeNull();
  });
});
