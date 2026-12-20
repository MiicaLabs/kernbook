import { useImperativeHandle, useRef, type Ref } from "react";
import { useI18n } from "../../i18n";
import { cn } from "../../lib/utils";
import { CHAPTERS } from "./chapters";
import { EASE, gsap, reducedMotion, useGSAP } from "./motion";

export interface ChapterSceneHandle {
  seek: (chapter: number) => void;
}

/** Seconds each chapter stays on screen, and the crossfade between two of them. */
const SEGMENT = 3;
const FADE = 0.5;

/**
 * Step 2: a looping tour of four whole screenshots in a bordered card, one GSAP timeline driving the crossfades,
 * with its chapters driven from the right pane. Under reduced motion the timeline never starts and the screenshot of the
 * chosen chapter stays still.
 */
export function ChapterScene({
  ref,
  chapter,
  onChapter,
}: {
  ref?: Ref<ChapterSceneHandle>;
  chapter: number;
  onChapter: (chapter: number) => void;
}) {
  const { t } = useI18n();
  const timeline = useRef<gsap.core.Timeline | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const animated = !reducedMotion();
  // The timeline outlives renders, so its callbacks read the latest handler from here.
  const report = useRef(onChapter);
  report.current = onChapter;

  useImperativeHandle(ref, () => ({
    seek: (next) => {
      onChapter(next);
      timeline.current?.seek(`c${next}`);
    },
  }));

  // Slide 0 is the base layer and never fades, so the loop's last crossfade lands on it; the others fade in over their
  // predecessor and are hidden once the next one has fully covered them.
  useGSAP(
    () => {
      if (!animated) return;
      const slides = gsap.utils.toArray<HTMLElement>(".ob-slide");
      const end = CHAPTERS.length * SEGMENT;
      const tl = gsap.timeline({ repeat: -1 });
      slides.forEach((slide, i) => {
        const at = i * SEGMENT;
        const last = i === slides.length - 1;
        tl.addLabel(`c${i}`, at).call(() => report.current(i), undefined, at);
        if (i > 0) tl.fromTo(slide, { autoAlpha: 0 }, { autoAlpha: 1, duration: FADE, ease: EASE }, at);
        if (i > 0 && !last) tl.set(slide, { autoAlpha: 0 }, at + SEGMENT + FADE);
      });
      tl.to(slides[slides.length - 1], { autoAlpha: 0, duration: FADE, ease: EASE }, end - FADE);
      timeline.current = tl;
      // A stale timeline left behind by a remount or a hot reload would keep reporting chapters on dead nodes.
      return () => {
        tl.kill();
        if (timeline.current === tl) timeline.current = null;
      };
    },
    { scope: frame, dependencies: [animated] },
  );

  return (
    <div ref={frame} className="flex size-full min-h-[420px] items-center justify-center p-4">
      {/* The card has the screenshots' own 16:10 ratio, so each one shows whole, never cropped or stretched. */}
      <div
        role="img"
        aria-label={t(CHAPTERS[chapter].title)}
        className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-divider bg-surface-card shadow-sm"
      >
        {CHAPTERS.map((c, i) => (
          <img
            key={c.image}
            src={c.image}
            alt=""
            draggable={false}
            className={cn(
              // Its own layer, and visibility flipped with the opacity: WebKit can otherwise skip repainting the fade.
              "ob-slide absolute inset-0 size-full object-cover will-change-[opacity]",
              i > 0 && (animated || i !== chapter) && "invisible opacity-0",
            )}
          />
        ))}
      </div>
    </div>
  );
}
