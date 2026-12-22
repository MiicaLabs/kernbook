import type { KernbookTransport } from "../../ports";
import { mockApp, mockBackground, mockDependencies } from "./app";
import { mockGit } from "./git";
import { mockKernel } from "./kernel";
import { mockNotebook } from "./notebook";
import { mockSecretsTransport } from "./secrets";
import { mockSetup } from "./setup";
import { mockWorkspace } from "./workspace";

export { resetMockSetup } from "./state";

/** The in-memory host of the browser preview and the tests. */
export const mockTransport: KernbookTransport = {
  ...mockSetup,
  ...mockKernel,
  ...mockWorkspace,
  ...mockNotebook,
  ...mockBackground,
  ...mockDependencies,
  ...mockSecretsTransport,
  ...mockGit,
  ...mockApp,
};
