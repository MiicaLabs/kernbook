import { Check, Pause, Play } from "lucide-react";
import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { useI18n } from "../../i18n";
import { Button } from "../../primitives/button";
import { LanguageGlyph } from "../LanguageGlyph";
import type { CellLanguage } from "../CodeCell";
import { EASE, gsap, reducedMotion, useGSAP } from "./motion";

/** One cell per v1 runtime, in the order the runtime check lists them. Each runs in its own kernel. */
export const SCENE_CELLS: { language: CellLanguage; label: string; kernel: string; code: string; result: string; took: string }[] = [
  { language: "rust", label: "rust", kernel: "evcxr", code: "(1..=10).sum::<u32>()", result: "55", took: "1.2 s" },
  { language: "python", label: "python", kernel: "ipykernel", code: "sum(range(1, 11))", result: "55", took: "9 ms" },
  { language: "sql", label: "sql", kernel: "duckdb", code: "SELECT 42 AS answer;", result: "answer │ 42", took: "3 ms" },
  { language: "ts", label: "ts", kernel: "deno", code: "[1, 2, 3].map((n) => n * 2)", result: "[ 2, 4, 6 ]", took: "21 ms" },
  { language: "go", label: "go", kernel: "gonb", code: 'fmt.Println("hello, go")', result: "hello, go", took: "0.4 s" },
];

export const BEATS = 5;
const label = (beat: number) => `beat${beat}`;
// Reduced motion shows one still frame: every cell has run.
const STILL_BEAT = 3;

export interface PolyglotSceneHandle {
  seek: (beat: number) => void;
}

/**
 * Step 2 of onboarding: a plain `.md` file becomes cells, each runs in its own local kernel one after the other,
 * and the outputs go to the cache so the file stays clean. Loops until paused; `onBeat` follows the timeline.
 */
export function PolyglotScene({ ref, onBeat }: { ref?: Ref<PolyglotSceneHandle>; onBeat: (beat: number) => void }) {
  const { t } = useI18n();
  const scope = useRef<HTMLDivElement>(null);
  const timeline = useRef<gsap.core.Timeline | null>(null);
  const reduce = useRef(false);
  const [userPaused, setUserPaused] = useState(false);
  const [hovered, setHovered] = useState(false);

  useGSAP(
    () => {
      reduce.current = reducedMotion();
      const q = gsap.utils.selector(scope);
      const cells = q(".pl-cell");
      const results = q(".pl-result");
      gsap.set([cells, q(".pl-kernel"), q(".pl-badge"), results, q(".pl-cache"), q(".pl-diff")], { autoAlpha: 0 });
      gsap.set(cells, { y: 8 });
      gsap.set(q(".pl-kernel"), { x: -6 });
      gsap.set([q(".pl-glow"), q(".pl-kernel-on")], { opacity: 0 });

      const tl = gsap.timeline({ repeat: -1, defaults: { ease: EASE, duration: 0.35 } });
      tl.addLabel(label(0), 0).call(onBeat, [0], 0);

      tl.addLabel(label(1), 2.4).call(onBeat, [1], label(1));
      tl.to(q(".pl-raw"), { autoAlpha: 0, duration: 0.25 }, label(1));
      tl.to(cells, { autoAlpha: 1, y: 0, stagger: 0.06 }, `${label(1)}+=0.1`);

      tl.addLabel(label(2), 4.6).call(onBeat, [2], label(2));
      tl.to(q(".pl-kernel"), { autoAlpha: 1, x: 0, stagger: 0.06 }, label(2));

      // v1 runs one cell at a time: each kernel lights up while its own cell runs.
      tl.addLabel(label(3), 6.6).call(onBeat, [3], label(3));
      SCENE_CELLS.forEach((_, i) => {
        const at = `${label(3)}+=${i * 0.6}`;
        tl.to([q(".pl-glow")[i], q(".pl-kernel-on")[i]], { opacity: 1, duration: 0.15 }, at);
        tl.to([q(".pl-badge")[i], results[i]], { autoAlpha: 1, duration: 0.25 }, `${at}+=0.3`);
        tl.to([q(".pl-glow")[i], q(".pl-kernel-on")[i]], { opacity: 0, duration: 0.25 }, `${at}+=0.45`);
      });

      tl.addLabel(label(4), 10.4).call(onBeat, [4], label(4));
      tl.to(results, { autoAlpha: 0, y: -4, stagger: 0.04, duration: 0.25 }, label(4));
      tl.to(q(".pl-cache"), { autoAlpha: 1 }, `${label(4)}+=0.2`);
      tl.to(q(".pl-diff"), { autoAlpha: 1 }, `${label(4)}+=0.45`);
      tl.to({}, { duration: 2.4 });

      if (reduce.current) {
        tl.seek(label(4)).pause();
        onBeat(STILL_BEAT);
      }
      timeline.current = tl;
    },
    { scope },
  );

  useGSAP(() => {
    const tl = timeline.current;
    if (!tl || reduce.current) return;
    tl.paused(userPaused || hovered);
  }, [userPaused, hovered]);

  useImperativeHandle(ref, () => ({
    seek: (beat) => {
      const tl = timeline.current;
      if (!tl) return;
      // A still frame for reduced motion: just after the beat's own motion, which jumps there without playing it.
      tl.seek(reduce.current ? (beat === BEATS - 1 ? tl.duration() - 0.01 : tl.labels[label(beat + 1)] - 0.01) : label(beat));
      onBeat(beat);
    },
  }));

  const paused = userPaused || reduce.current;
  return (
    <div
      ref={scope}
      role="group"
      aria-label={t("onboarding.flow.scene")}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className="relative flex h-full w-full flex-col gap-4"
    >
      <div className="flex items-center justify-between">
        <span className="rounded-full border border-divider bg-surface-inset px-3 py-1 font-mono text-[11px] text-on-surface-variant">
          runbook.md
        </span>
        {!reduce.current && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t(paused ? "onboarding.flow.play" : "onboarding.flow.pause")}
            onClick={() => setUserPaused((p) => !p)}
            className="rounded-full text-on-surface-muted"
          >
            {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          </Button>
        )}
      </div>

      <div aria-hidden className="relative flex-1">
        <pre className="pl-raw absolute inset-0 overflow-hidden font-mono text-[11px] leading-[17px] text-on-surface-variant">
          {"# Runbook\n\n" + SCENE_CELLS.map((c) => "```" + c.label + "\n" + c.code + "\n```").join("\n")}
        </pre>
        <ol className="flex flex-col gap-2">
          {SCENE_CELLS.map((cell) => (
            <li key={cell.language} className="grid grid-cols-[minmax(0,1fr)_92px] items-center gap-3">
              <div className="pl-cell relative rounded-xl border border-divider bg-surface-card px-3 py-2">
                <span className="pl-glow pointer-events-none absolute -inset-px rounded-xl border border-primary shadow-[var(--qs-active-ring)]" />
                <div className="flex items-center gap-2">
                  <LanguageGlyph language={cell.language} size={14} />
                  <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-on-surface">{cell.code}</code>
                  <span className="pl-badge inline-flex shrink-0 items-center gap-1 font-mono text-[10.5px] text-emerald">
                    <Check className="size-3" strokeWidth={2.5} />
                    {cell.took}
                  </span>
                </div>
                <p className="pl-result mt-1 pl-[22px] font-mono text-[11px] text-on-surface-variant">{cell.result}</p>
              </div>
              <span className="pl-kernel relative inline-flex h-7 items-center justify-center rounded-full border border-divider bg-surface-inset px-2.5 font-mono text-[10.5px] text-on-surface-variant">
                <span className="pl-kernel-on absolute -inset-px rounded-full border border-primary bg-primary-container" />
                <span className="relative">{cell.kernel}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>

      <div aria-hidden className="flex items-center gap-2 font-mono text-[11px]">
        <span className="pl-cache rounded-full border border-divider bg-surface-inset px-3 py-1 text-on-surface-variant">
          {t("onboarding.flow.cache")}
        </span>
        <span className="pl-diff rounded-full border border-emerald/40 bg-surface-inset px-3 py-1 text-on-surface-variant">
          git diff runbook.md <span className="text-emerald">+0</span> <span className="text-error">−0</span>
        </span>
      </div>
    </div>
  );
}
