// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../../i18n";
import { DemoVideoScene, type DemoVideoHandle } from "./DemoVideoScene";
import { chapterAt } from "./demo-video";

const media = vi.hoisted(() => ({ webm: undefined as string | undefined, mp4: undefined as string | undefined, poster: undefined as string | undefined }));
vi.mock("./demo-video", async (actual) => ({ ...(await actual<typeof import("./demo-video")>()), DEMO_MEDIA: media }));

const play = vi.fn(() => Promise.resolve());
beforeEach(() => {
  Object.assign(media, { webm: "/demo.webm", mp4: "/demo.mp4", poster: undefined });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("pause"));
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  play.mockClear();
  document.documentElement.classList.remove("reduce-motion");
});

const show = (chapter = 0) => {
  const ref = createRef<DemoVideoHandle>();
  const onChapter = vi.fn();
  const view = render(
    <I18nProvider locale="en">
      <DemoVideoScene ref={ref} chapter={chapter} onChapter={onChapter} />
    </I18nProvider>,
  );
  return { ref, onChapter, view };
};

describe("DemoVideoScene", () => {
  it("maps a time to the chapter that has started", () => {
    expect([0, 3.4, 3.5, 9, 60].map(chapterAt)).toEqual([0, 0, 1, 2, 3]);
  });

  it("plays both sources and follows the clip's chapters", () => {
    const { onChapter } = show();
    const video = document.querySelector("video") as HTMLVideoElement;
    expect([...video.querySelectorAll("source")].map((s) => s.type)).toEqual(["video/webm", "video/mp4"]);
    video.currentTime = 8;
    fireEvent.timeUpdate(video);
    expect(onChapter).toHaveBeenLastCalledWith(2);
  });

  it("seeks to a chapter's timestamp and resumes playback", () => {
    const { ref, onChapter } = show();
    act(() => ref.current?.seek(3));
    expect((document.querySelector("video") as HTMLVideoElement).currentTime).toBe(10.5);
    expect(play).toHaveBeenCalled();
    expect(onChapter).toHaveBeenCalledWith(3);
  });

  it("pauses and plays from the floating button", () => {
    show();
    const video = document.querySelector("video") as HTMLVideoElement;
    Object.defineProperty(video, "paused", { configurable: true, get: () => false });
    fireEvent.click(screen.getByRole("button", { name: "Pause the video" }));
    expect(screen.getByRole("button", { name: "Play the video" })).toBeTruthy();
  });

  it("falls back to the still card when the clip cannot play", () => {
    show(1);
    fireEvent.error(document.querySelector("source[type='video/mp4']") as HTMLSourceElement);
    expect(document.querySelector("video")).toBeNull();
    expect(screen.getByRole("img", { name: /Type \/ to add a heading/ })).toBeTruthy();
  });

  it("shows the still card without the clip, and under reduced motion", () => {
    Object.assign(media, { webm: undefined, mp4: undefined });
    show();
    expect(document.querySelector("video")).toBeNull();
    expect(screen.queryByRole("button", { name: /video/ })).toBeNull();
    cleanup();
    Object.assign(media, { webm: "/demo.webm", poster: "/poster.webp" });
    document.documentElement.classList.add("reduce-motion");
    show();
    expect(document.querySelector("video")).toBeNull();
    expect(screen.getByRole("img", { name: /short tour/ }).getAttribute("src")).toBe("/poster.webp");
  });
});
