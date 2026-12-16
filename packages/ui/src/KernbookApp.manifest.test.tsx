// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { KernbookApp } from "./KernbookApp";
import { mockTransport } from "./context/transport-context";
import type { KernbookTransport, WorkspaceManifest } from "./ports";

afterEach(cleanup);

const manifest: WorkspaceManifest = {
  schema_version: 1,
  workspace: { name: null, description: null, default_language: null, ignore_paths: ["drafts"] },
  runtimes: { enabled: [] },
  sync: { default_branch: null, auto_fetch: false },
};

const transport: KernbookTransport = {
  ...mockTransport,
  getUserPreferences: async () => null,
  getRuntimeStatus: async () => ({ ...(await mockTransport.getRuntimeStatus()), workspace_dir: "/w" }),
  listWorkspaceTree: async () => [
    { kind: "dir", name: "drafts", path: "/w/drafts", children: [] },
    { kind: "file", name: "notes.md", path: "/w/notes.md", file_kind: "md" },
  ],
  readWorkspaceManifest: async () => ({ manifest, diagnostics: [] }),
};

describe("the workspace manifest", () => {
  it("hides the ignored paths from the file tree", async () => {
    render(<KernbookApp transport={transport} />);
    await screen.findByText("notes.md");
    await waitFor(() => expect(screen.queryByText("drafts")).toBeNull());
  });
});
