import { useLayoutEffect, useRef, useState, type UIEvent } from "react";
import {
  clampWidth,
  fitWidths,
  layoutStore,
  maxWidth,
  useSavedWidths,
  useViewportWidth,
  type Side,
} from "../lib/layout-store";
import type { ActiveRoute } from "./notebook-helpers";

/** Which side panels show, how wide they are, and the main pane's scroll position per page. */
export function useShellLayout(view: ActiveRoute) {
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const savedWidths = useSavedWidths();
  const viewport = useViewportWidth();
  // A request to show one inspector tab; `at` makes the same tab requestable twice.
  const [inspectorTab, setInspectorTab] = useState<{ tab: string; at: number } | null>(null);
  const showInspectorTab = (tab: string) => {
    setRightOpen(true);
    setInspectorTab({ tab, at: Date.now() });
  };

  // Every page opens at its top, not at the scroll position the previous page left on the shared container.
  // The notebook stays mounted behind the other pages, so it gets back the offset it was left at.
  const mainRef = useRef<HTMLElement>(null);
  const notebookScroll = useRef(0);
  useLayoutEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = view === "notebook" ? notebookScroll.current : 0;
  }, [view]);
  const onMainScroll = (e: UIEvent<HTMLElement>) => {
    if (view === "notebook") notebookScroll.current = e.currentTarget.scrollTop;
  };

  const isNotebook = view === "notebook";
  const showInspector = isNotebook && rightOpen;
  // The first-launch screen stands alone: no file list and no search, the palette stays on its shortcut.
  const focusView = view === "onboarding";
  const sidebarOpen = leftOpen && !focusView;
  const open = { left: sidebarOpen, right: showInspector };
  const widths = fitWidths(savedWidths, open, viewport);
  const resize = (side: Side, width: number) => layoutStore.set(side, clampWidth(side, width, widths, open, viewport));
  const maxFor = (side: Side) => maxWidth(side, widths, open, viewport);

  return {
    setLeftOpen,
    setRightOpen,
    inspectorTab,
    showInspectorTab,
    mainRef,
    onMainScroll,
    isNotebook,
    showInspector,
    focusView,
    sidebarOpen,
    widths,
    resize,
    maxFor,
  };
}

export type ShellLayout = ReturnType<typeof useShellLayout>;
