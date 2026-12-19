import { useRef } from "react";
import { BrandMonogram } from "../BrandMonogram";
import { LanguageGlyph } from "../LanguageGlyph";
import { SCENE_CELLS } from "./PolyglotScene";
import { EASE, gsap, reducedMotion, useGSAP } from "./motion";

/** Step 1: the five runtimes around the kernbook mark. A still picture, with a one-time entrance. */
export function IntroScene() {
  const scope = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (reducedMotion()) return;
      gsap.from(".intro-pill", { autoAlpha: 0, scale: 0.96, duration: 0.4, stagger: 0.05, ease: EASE, delay: 0.1 });
    },
    { scope },
  );

  return (
    <div ref={scope} aria-hidden className="relative m-auto aspect-square w-full max-w-[340px]">
      <div className="absolute inset-[18%] rounded-full border border-dashed border-divider" />
      <div className="absolute inset-0 flex items-center justify-center">
        <BrandMonogram size={72} />
      </div>
      {SCENE_CELLS.map((cell, i) => {
        // Evenly spaced on the dashed ring, starting at the top.
        const angle = (i / SCENE_CELLS.length) * 2 * Math.PI - Math.PI / 2;
        return (
          <span
            key={cell.language}
            className="intro-pill absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full border border-divider bg-surface-card px-3 py-1.5 font-mono text-[11px] text-on-surface"
            style={{ left: `${50 + 32 * Math.cos(angle)}%`, top: `${50 + 32 * Math.sin(angle)}%` }}
          >
            <LanguageGlyph language={cell.language} size={14} />
            {cell.label}
          </span>
        );
      })}
    </div>
  );
}
