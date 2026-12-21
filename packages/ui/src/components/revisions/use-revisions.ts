import { useEffect, useState } from "react";
import { useTransport } from "../../context/transport-context";
import type { Revision } from "../../ports";

/**
 * The notebook's revisions, newest first. Read again when the notebook changes or `version` moves on (a save,
 * a restore or a Git change). A notebook without a file has none.
 */
export function useRevisions(path: string | null | undefined, version: number): Revision[] {
  const transport = useTransport();
  const [revisions, setRevisions] = useState<Revision[]>([]);
  useEffect(() => {
    if (!path) {
      setRevisions([]);
      return;
    }
    let live = true;
    transport.listRevisions(path).then(
      (list) => live && setRevisions(list),
      () => live && setRevisions([]),
    );
    return () => {
      live = false;
    };
  }, [transport, path, version]);
  return revisions;
}
