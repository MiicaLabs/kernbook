import { useCallback, useEffect, useRef, useState } from "react";
import type { GitHubAuthState, GitRepoStatus, KernbookTransport } from "../../ports";

/** The repository status and the GitHub sign-in state, read on mount and again on `refresh`. */
export function useGitStatus(transport: KernbookTransport) {
  const [status, setStatus] = useState<GitRepoStatus | null>(null);
  const [auth, setAuth] = useState<GitHubAuthState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    const [repo, github] = await Promise.allSettled([transport.gitStatus(), transport.githubAuthStatus()]);
    if (!alive.current) return;
    if (repo.status === "fulfilled") {
      setStatus(repo.value);
      setError(null);
    } else {
      setError(String(repo.reason));
    }
    if (github.status === "fulfilled") setAuth(github.value);
  }, [transport]);

  useEffect(() => {
    alive.current = true;
    void refresh();
    return () => {
      alive.current = false;
    };
  }, [refresh]);

  return { status, auth, error, refresh };
}

/** How many distinct files differ from HEAD. */
export const changedCount = (status: GitRepoStatus) =>
  new Set([...status.staged, ...status.modified, ...status.untracked]).size;
