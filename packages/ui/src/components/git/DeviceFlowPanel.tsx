import { Check, Copy, ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTransport } from "../../context/transport-context";
import { useI18n } from "../../i18n";
import type { GitHubAuthState, GitHubDeviceFlowChallenge, KernbookTransport } from "../../ports";
import { Button } from "../../primitives/button";

type Phase =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "waiting"; challenge: GitHubDeviceFlowChallenge }
  | { kind: "failed"; reason: "denied" | "expired" | "error"; message: string | null };

/**
 * GitHub sign-in with the Device Flow, and the signed-in state. While a code is shown it asks GitHub every
 * `interval_secs`; closing the panel cancels the pending flow.
 */
export function DeviceFlowPanel({
  auth,
  remoteOnGithub = true,
  transport: given,
  onAuthChange,
}: {
  auth: GitHubAuthState | null;
  /** False when the remote is elsewhere: the panel then only explains that Git handles that remote. */
  remoteOnGithub?: boolean;
  transport?: KernbookTransport;
  /** Called after a sign-in or sign-out, so the caller can read the new state. */
  onAuthChange: () => void;
}) {
  const fromContext = useTransport();
  const transport = given ?? fromContext;
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [copied, setCopied] = useState(false);
  const flowId = useRef<string | null>(null);
  const change = useRef(onAuthChange);
  change.current = onAuthChange;

  const challenge = phase.kind === "waiting" ? phase.challenge : null;
  useEffect(() => {
    if (!challenge) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await transport.githubDeviceFlowPoll(challenge.flow_id);
        if (cancelled) return;
        if (result.status === "pending") {
          timer = setTimeout(() => void poll(), Math.max(result.interval_secs, 1) * 1000);
          return;
        }
        flowId.current = null;
        if (result.status === "authorized") {
          setPhase({ kind: "idle" });
          change.current();
        } else if (result.status === "cancelled") {
          setPhase({ kind: "idle" });
        } else {
          setPhase({ kind: "failed", reason: result.status === "denied" || result.status === "expired" ? result.status : "error", message: result.message });
        }
      } catch (err) {
        if (!cancelled) setPhase({ kind: "failed", reason: "error", message: String(err) });
      }
    };
    timer = setTimeout(() => void poll(), challenge.interval_secs * 1000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [challenge, transport]);

  // Leaving with a code on screen frees it on the host.
  useEffect(
    () => () => {
      if (flowId.current) void transport.githubDeviceFlowCancel(flowId.current).catch(() => {});
    },
    [transport],
  );

  const start = async () => {
    setPhase({ kind: "starting" });
    try {
      const next = await transport.githubDeviceFlowStart();
      flowId.current = next.flow_id;
      setPhase({ kind: "waiting", challenge: next });
    } catch (err) {
      setPhase({ kind: "failed", reason: "error", message: String(err) });
    }
  };

  const cancel = () => {
    if (flowId.current) void transport.githubDeviceFlowCancel(flowId.current).catch(() => {});
    flowId.current = null;
    setPhase({ kind: "idle" });
  };

  const disconnect = async () => {
    await transport.githubAuthDisconnect().catch(() => {});
    onAuthChange();
  };

  const copy = async (code: string) => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const body = () => {
    if (auth?.source === "github_oauth" && auth.connected) {
      return (
        <div className="flex items-center justify-between gap-2">
          <p data-testid="device-connected" className="text-[13px] text-on-surface">
            {t("device.connectedAs", { user: auth.username ?? "" })}
          </p>
          <Button variant="outline" size="sm" data-testid="device-disconnect" onClick={() => void disconnect()} className="h-7 rounded-full border-divider text-xs">
            {t("device.disconnect")}
          </Button>
        </div>
      );
    }
    if (!remoteOnGithub) return <p className="text-[12px] text-on-surface-muted">{t("device.notGithub")}</p>;
    if (auth && !auth.oauth_configured) {
      return <p data-testid="device-guidance" className="text-[12px] text-on-surface-muted">{t("device.guidance")}</p>;
    }
    if (phase.kind === "waiting") {
      const { challenge: c } = phase;
      return (
        <div className="flex flex-col gap-2" data-testid="device-challenge">
          <p className="text-[12px] text-on-surface-variant">{t("device.steps")}</p>
          <div className="flex items-center gap-2">
            <code
              data-testid="device-user-code"
              aria-label={t("device.codeLabel")}
              className="rounded-lg border border-divider bg-surface-inset px-3 py-1.5 font-mono text-[22px] font-semibold tracking-[0.2em] text-on-surface select-all"
            >
              {c.user_code}
            </code>
            <Button variant="outline" size="sm" data-testid="device-copy" onClick={() => void copy(c.user_code)} className="h-8 gap-1 rounded-full border-divider text-xs">
              {copied ? <Check className="size-3.5 text-emerald" /> : <Copy className="size-3.5" />}
              {copied ? t("common.copied") : t("common.copy")}
            </Button>
          </div>
          <Button
            variant="outline"
            size="sm"
            data-testid="device-open"
            onClick={() => void transport.openExternalUrl(c.verification_uri)}
            className="h-8 w-fit gap-1.5 rounded-full border-divider text-xs"
          >
            <ExternalLink className="size-3.5" />
            {t("device.openGithub")}
          </Button>
          <p role="status" className="text-[12px] text-on-surface-muted">{t("device.waiting")}</p>
          <Button variant="ghost" size="sm" data-testid="device-cancel" onClick={cancel} className="h-7 w-fit rounded-full text-xs text-on-surface-variant">
            {t("device.cancel")}
          </Button>
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-2">
        {phase.kind === "failed" && (
          <p role="alert" data-testid="device-error" className="text-[12px] text-on-error-container">
            {phase.reason === "error" ? t("device.error", { message: phase.message ?? "" }) : t(`device.${phase.reason}`)}
          </p>
        )}
        <Button
          size="sm"
          data-testid="device-connect"
          disabled={phase.kind === "starting"}
          onClick={() => void start()}
          className="h-8 w-fit rounded-full bg-primary px-4 text-xs text-on-primary hover:opacity-90"
        >
          {phase.kind === "starting" ? t("device.starting") : phase.kind === "failed" ? t("device.retry") : t("device.connect")}
        </Button>
      </div>
    );
  };

  return (
    <section aria-label={t("device.title")} data-testid="device-flow" className="flex flex-col gap-2">
      {body()}
    </section>
  );
}
