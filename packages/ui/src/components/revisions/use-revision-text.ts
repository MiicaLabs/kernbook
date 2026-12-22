import { useEffect, useRef, useState } from "react";
import { useTransport } from "../../context/transport-context";

/** Fetches the text of the revisions the page shows, once each. */
export function useRevisionText(path: string | null, ids: (number | undefined)[], version: number) {
  const transport = useTransport();
  const cache = useRef(new Map<string, string>());
  const [texts, setTexts] = useState<Record<number, string>>({});
  const [failed, setFailed] = useState(false);
  const wanted = ids.filter((id): id is number => id !== undefined);
  const key = wanted.join(",");
  useEffect(() => {
    if (!path) return;
    let live = true;
    setFailed(false);
    void Promise.all(
      wanted.map(async (id) => {
        const cached = cache.current.get(`${path}:${id}`);
        if (cached !== undefined) return [id, cached] as const;
        const { content } = await transport.getRevision(path, id);
        cache.current.set(`${path}:${id}`, content);
        return [id, content] as const;
      }),
    ).then(
      (pairs) => live && setTexts(Object.fromEntries(pairs)),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
    // `key` stands for the list of ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transport, path, key, version]);
  return { texts, failed };
}
