import { useRef } from "react";
import { BrandMonogram } from "../BrandMonogram";
import { LanguageGlyph } from "../LanguageGlyph";
import { RUNTIMES } from "./runtimes";
import { EASE, gsap, reducedMotion, useGSAP } from "./motion";

/** Step 1: the five runtimes around the kernbook mark. A still picture, with a one-time entrance. */
export function IntroScene() {
  const scope = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (reducedMotion()) return;
      gsap.fromTo(".intro-pill", { opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1, duration: 0.26, stagger: 0.05, ease: EASE, delay: 0.08 });
    },
    { scope },
  );

  return (
    <div ref={scope} aria-hidden className="relative m-auto aspect-square w-full max-w-[440px]">
      <div className="absolute inset-[14%] rounded-full border border-dashed border-divider" />
      <div className="absolute inset-0 flex items-center justify-center">
        <BrandMonogram size={96} />
      </div>
      {RUNTIMES.map((cell, i) => {
        // Evenly spaced on the dashed ring, starting at the top.
        const angle = (i / RUNTIMES.length) * 2 * Math.PI - Math.PI / 2;
        return (
          <span
            key={cell.language}
            className="intro-pill absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full border border-divider bg-surface-card px-3.5 py-2 font-mono text-[12px] text-on-surface"
            style={{ left: `${50 + 36 * Math.cos(angle)}%`, top: `${50 + 36 * Math.sin(angle)}%` }}
          >
            <LanguageGlyph language={cell.language} size={16} />
            {cell.label}
          </span>
        );
      })}
    </div>
  );
}
