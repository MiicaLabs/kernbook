import type { TranslationKey } from "../../i18n";
import notes from "../../assets/onboarding/chapter-2.webp";
import cells from "../../assets/onboarding/chapter-1.webp";
import palette from "../../assets/onboarding/chapter-4.webp";
import variables from "../../assets/onboarding/chapter-3.webp";

/** Step 2's chapters, a 16:10 screenshot each. */
export const CHAPTERS: { title: TranslationKey; image: string }[] = [
  { title: "onboarding.flow.chapter1", image: cells },
  { title: "onboarding.flow.chapter2", image: notes },
  { title: "onboarding.flow.chapter3", image: variables },
  { title: "onboarding.flow.chapter4", image: palette },
];
