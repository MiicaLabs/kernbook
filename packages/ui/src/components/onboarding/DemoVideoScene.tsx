import { Pause, Play } from "lucide-react";
import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { useI18n } from "../../i18n";
import { cn } from "../../lib/utils";
import { Button } from "../../primitives/button";
import { CHAPTERS, CHAPTER_TIMESTAMPS, DEMO_MEDIA, chapterAt } from "./demo-video";
import { EASE, gsap, reducedMotion, useGSAP } from "./motion";

export interface DemoVideoHandle {
  seek: (chapter: number) => void;
}

/**
 * Step 2: the demo clip in a 16:9 frame, with its chapters driven from the right pane. Without the clip, under
 * reduced motion, or when the platform cannot decode it, a still card (or the poster) stands in, never an empty player.
 */
export function DemoVideoScene({
  ref,
  chapter,
  onChapter,
}: {
  ref?: Ref<DemoVideoHandle>;
  chapter: number;
  onChapter: (chapter: number) => void;
}) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const fills = useRef<(HTMLSpanElement | null)[]>([]);
  const card = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const playable = !failed && !!(DEMO_MEDIA.webm || DEMO_MEDIA.mp4) && !reducedMotion();

  useImperativeHandle(ref, () => ({
    seek: (next) => {
      onChapter(next);
      const el = video.current;
      if (!el) return;
      el.currentTime = CHAPTER_TIMESTAMPS[next];
      void el.play().catch(() => {});
    },
  }));

  // Each segment of the bar fills through its own chapter; transforms only, eased by the CSS transition.
  const onTime = () => {
    const el = video.current;
    if (!el) return;
    onChapter(chapterAt(el.currentTime));
    CHAPTER_TIMESTAMPS.forEach((start, i) => {
      const end = CHAPTER_TIMESTAMPS[i + 1] ?? (el.duration || start + 1);
      const done = Math.min(1, Math.max(0, (el.currentTime - start) / (end - start)));
      fills.current[i]?.style.setProperty("transform", `scaleX(${done})`);
    });
  };

  const toggle = () => {
    const el = video.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  };

  // The still card crossfades to the chosen chapter.
  useGSAP(
    () => {
      if (playable || !card.current) return;
      gsap.fromTo(
        card.current,
        { opacity: 0, y: reducedMotion() ? 0 : 4 },
        { opacity: 1, y: 0, duration: 0.2, ease: EASE, overwrite: "auto" },
      );
    },
    { dependencies: [chapter, playable] },
  );

  return (
    <div className="m-auto w-full max-w-[560px]">
      <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-divider bg-[#0e0f12]">
        {playable ? (
          <>
            <video
              ref={video}
              autoPlay
              loop
              muted
              playsInline
              poster={DEMO_MEDIA.poster}
              aria-label={t("onboarding.flow.scene")}
              onTimeUpdate={onTime}
              onPlay={() => setPaused(false)}
              onPause={() => setPaused(true)}
              onError={() => setFailed(true)}
              className="size-full object-cover"
            >
              {DEMO_MEDIA.webm && <source src={DEMO_MEDIA.webm} type="video/webm" />}
              {/* A source that cannot load does not fire on the video: the last one failing means none will play. */}
              {DEMO_MEDIA.mp4 && <source src={DEMO_MEDIA.mp4} type="video/mp4" onError={() => setFailed(true)} />}
            </video>
            <Button
              size="icon"
              variant="secondary"
              aria-label={t(paused ? "onboarding.flow.play" : "onboarding.flow.pause")}
              onClick={toggle}
              className="absolute right-3 bottom-4 rounded-full bg-black/55 text-white backdrop-blur-sm hover:bg-black/70 active:scale-[0.97]"
            >
              {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
            </Button>
            <div aria-hidden className="absolute inset-x-3 bottom-2 flex gap-1">
              {CHAPTERS.map((c, i) => (
                <span key={c.title} className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/20">
                  <span
                    ref={(el) => {
                      fills.current[i] = el;
                    }}
                    className="block h-full origin-left scale-x-0 bg-white transition-transform duration-250 ease-linear"
                  />
                </span>
              ))}
            </div>
          </>
        ) : DEMO_MEDIA.poster ? (
          <img src={DEMO_MEDIA.poster} alt={t("onboarding.flow.scene")} className="size-full object-cover" />
        ) : (
          <div
            ref={card}
            role="img"
            aria-label={t(CHAPTERS[chapter].title)}
            className="flex size-full flex-col items-center justify-center gap-4 p-8 text-center"
          >
            <span className="rounded-xl border border-white/15 bg-white/5 px-4 py-2 font-mono text-[22px] text-white">
              {CHAPTERS[chapter].badge}
            </span>
            <p className="max-w-[36ch] text-[15px] leading-6 text-white/80">{t(CHAPTERS[chapter].title)}</p>
            <div className="flex gap-1.5">
              {CHAPTERS.map((c, i) => (
                <span key={c.title} className={cn("size-1.5 rounded-full", i === chapter ? "bg-white" : "bg-white/25")} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
