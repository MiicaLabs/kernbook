import type { TranslationKey } from "../../i18n";

/**
 * Step 2's demo clip. Drop `onboarding-demo.webm`, `onboarding-demo.mp4` and `onboarding-demo-poster.webp` into
 * `packages/ui/src/assets/` and the player turns on at the next build; until then the step shows a still card.
 */
const media = import.meta.glob<string>("../../assets/onboarding-demo*.{webm,mp4,webp}", {
  eager: true,
  query: "?url",
  import: "default",
});
const find = (suffix: string) => Object.entries(media).find(([path]) => path.endsWith(suffix))?.[1];

export const DEMO_MEDIA = {
  webm: find("onboarding-demo.webm"),
  mp4: find("onboarding-demo.mp4"),
  poster: find("onboarding-demo-poster.webp"),
};

/** Where each chapter starts in the clip, in seconds. Update once the final clip is in. */
export const CHAPTER_TIMESTAMPS = [0, 3.5, 7.0, 10.5];

export const CHAPTERS: { title: TranslationKey; badge: string }[] = [
  { title: "onboarding.flow.chapter1", badge: ".md" },
  { title: "onboarding.flow.chapter2", badge: "/" },
  { title: "onboarding.flow.chapter3", badge: "{x}" },
  { title: "onboarding.flow.chapter4", badge: "git diff" },
];

/** The chapter playing at `time`: the last one that has started. */
export const chapterAt = (time: number) => Math.max(0, CHAPTER_TIMESTAMPS.filter((start) => time >= start).length - 1);
