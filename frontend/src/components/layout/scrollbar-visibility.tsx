"use client";

import { useEffect } from "react";

/** How long a scrollbar stays visible after the last scroll. */
const HIDE_AFTER_MS = 900;

/**
 * Shows a scrollbar only while its container is being scrolled: marks the scrolling element `data-scrolling` and removes the mark a
 * moment after the last scroll event (the thumb is transparent otherwise, see globals.css). One capturing listener covers the page
 * and every nested scroller, present or added later. Dragging the thumb scrolls, so it stays visible while it is dragged.
 */
export function ScrollbarVisibility() {
  useEffect(() => {
    const timers = new WeakMap<Element, number>();
    const onScroll = (event: Event) => {
      const target = event.target instanceof Element ? event.target : document.documentElement;
      target.setAttribute("data-scrolling", "");
      window.clearTimeout(timers.get(target));
      timers.set(target, window.setTimeout(() => target.removeAttribute("data-scrolling"), HIDE_AFTER_MS));
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);
  return null;
}
