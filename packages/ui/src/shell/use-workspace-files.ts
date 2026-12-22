import { useCallback, useRef, useState, type RefObject } from "react";
import { toast } from "sonner";
import { useTransport } from "../context/transport-context";
import { useWorkspaceWatch } from "../hooks/use-workspace-watch";
import type { NotebookDocument, WorkspaceFile } from "../ports";
import { basename } from "./notebook-helpers";

/**
 * The open folder's notebook files. Refreshed after a change made outside the app: only the list is replaced, the open
 * notebook and its unsaved edits are left alone, except that a file removed from disk is flagged unsaved so Save
 * restores it.
 */
export function useWorkspaceFiles(docRef: RefObject<NotebookDocument | null>, setDirty: (dirty: boolean) => void) {
  const transport = useTransport();
  const [files, setFiles] = useState<WorkspaceFile[]>([]);
  const refreshFiles = useCallback(
    () => transport.listWorkspaceFiles().then(setFiles, () => setFiles([])),
    [transport],
  );
  const filesRef = useRef(files);
  filesRef.current = files;
  const syncFilesFromDisk = useCallback(() => {
    transport.listWorkspaceFiles().then((next) => {
      const open = docRef.current?.path;
      const removed =
        open &&
        filesRef.current.some((f) => f.path === open) &&
        !next.some((f) => f.path === open);
      setFiles(next);
      if (removed) {
        setDirty(true);
        toast.warning(`${basename(open)} was removed from disk. Save to restore it.`);
      }
    }, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the ref and the state setter never change
  }, [transport]);
  useWorkspaceWatch(transport, syncFilesFromDisk);
  return { files, refreshFiles };
}
