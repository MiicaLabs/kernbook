// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../i18n";
import { ChapterScene, type ChapterSceneHandle } from "./ChapterScene";
import { CHAPTERS } from "./chapters";
import { gsap } from "./motion";

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("reduce-motion");
});

const show = (chapter = 0) => {
  const ref = createRef<ChapterSceneHandle>();
  const onChapter = vi.fn();
  render(
    <I18nProvider locale="en">
      <ChapterScene ref={ref} chapter={chapter} onChapter={onChapter} />
    </I18nProvider>,
  );
  return { ref, onChapter };
};

describe("ChapterScene", () => {
  it("stacks one screenshot per chapter", () => {
    show();
    expect(document.querySelectorAll("img")).toHaveLength(CHAPTERS.length);
  });

  it("plays on its own: the next screenshot fades in and the chapter follows", async () => {
    const { onChapter } = show();
    gsap.globalTimeline.timeScale(40);
    try {
      await vi.waitFor(() => expect(onChapter).toHaveBeenCalledWith(1), { timeout: 2000 });
      const second = document.querySelectorAll<HTMLElement>(".ob-slide")[1];
      await vi.waitFor(() => expect(Number(second.style.opacity)).toBeGreaterThan(0), { timeout: 2000 });
    } finally {
      gsap.globalTimeline.timeScale(1);
    }
  });

  it("jumps to a chapter", () => {
    const { ref, onChapter } = show();
    act(() => ref.current?.seek(3));
    expect(onChapter).toHaveBeenLastCalledWith(3);
  });

  it("holds the chosen chapter's screenshot still under reduced motion", () => {
    document.documentElement.classList.add("reduce-motion");
    const { onChapter } = show(2);
    expect(onChapter).not.toHaveBeenCalled();
    const shown = [...document.querySelectorAll("img")].map((img) => !img.classList.contains("opacity-0"));
    expect(shown).toEqual([true, false, true, false]);
    expect(screen.getByRole("img", { name: /server can keep running/ })).toBeTruthy();
  });
});
