import { useI18n, type TranslationKey } from "../i18n";
import type { KernelTimingReport, PoolStateDto } from "../ports";
import { Badge } from "../primitives/badge";

const DISABLED_REASON = {
  preference: "pool.reason.preference",
  untrusted: "pool.reason.untrusted",
  rust_missing: "pool.reason.rust_missing",
} as const satisfies Record<string, TranslationKey>;

const BADGE: Record<PoolStateDto["rust"]["state"], { label: TranslationKey; className: string }> = {
  cold: { label: "pool.cold", className: "bg-surface-inset text-on-surface-variant" },
  warming: { label: "pool.warming", className: "bg-amber-container text-on-amber-container" },
  warm: { label: "pool.warm", className: "bg-emerald-container text-on-emerald-container" },
  disabled: { label: "pool.disabled", className: "bg-surface-inset text-on-surface-variant" },
};

const ms = (value: number | null | undefined) => (value == null ? "—" : `${Math.round(value)} ms`);

/** State of the pre-warmed Rust kernel and how long its start took. */
export function PoolStatus({ pool, timing }: { pool: PoolStateDto; timing: KernelTimingReport | null }) {
  const { t } = useI18n();
  const slot = pool.rust;
  const badge = BADGE[slot.state];
  return (
    <article className="rounded-[14px] bg-surface-card border border-divider cell-elevation p-4 flex flex-col gap-3">
      <div className="flex items-center gap-2 flex-wrap">
        <h2 className="text-[18px] font-semibold tracking-[-0.2px] text-on-surface">{t("pool.title")}</h2>
        <Badge
          variant="outline"
          data-testid="pool-state-badge"
          data-state={slot.state}
          className={`h-auto border-divider px-2.5 py-0.5 font-mono text-[11px] font-normal ${badge.className}`}
        >
          {t(badge.label)}
        </Badge>
        {slot.state === "disabled" && (
          <span className="text-[12px] text-on-surface-variant">{t(DISABLED_REASON[slot.reason])}</span>
        )}
      </div>
      <dl className="grid grid-cols-3 gap-3 text-[12px]">
        <Metric label={t("pool.spawnToReady")} value={ms(timing?.spawn_to_ready_ms)} />
        <Metric label={t("pool.warmupCell")} value={ms(timing?.warmup_cell_ms)} />
        <Metric
          label={t("pool.firstUserCell")}
          testId="kernel-timing-first-user"
          value={ms(timing?.first_user_cell_ms)}
          note={
            timing?.first_user_from_warm_slot == null
              ? null
              : timing.first_user_from_warm_slot
                ? t("pool.warmSlot")
                : t("pool.coldStart")
          }
        />
      </dl>
    </article>
  );
}

function Metric({ label, value, note, testId }: { label: string; value: string; note?: string | null; testId?: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-on-surface-variant">{label}</dt>
      <dd data-testid={testId} className="font-mono tabular-nums text-on-surface">
        {value}
        {note && <span className="ml-1.5 text-on-surface-variant">({note})</span>}
      </dd>
    </div>
  );
}
