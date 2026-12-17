/**
 * The page's scroller. In Arabic (`<html dir="rtl">`) the `<body>` is the scroller instead of the window (see globals.css), because
 * the browser puts the window's own scrollbar on the side of ITS interface language, while an element's scrollbar follows the
 * element's direction - which puts it on the left, where an Arabic page wants it. In English the window scrolls, as always.
 * Browser-only: every function reads `document`.
 */
// the workspace shell keeps the window as its scroller even in Arabic (globals.css), so ask the body itself
const bodyScrolls = () => document.documentElement.dir === "rtl" && getComputedStyle(document.body).overflowY === "auto";

/** How far the page is scrolled. */
export const pageScrollTop = (): number => (bodyScrolls() ? document.body.scrollTop : window.scrollY);

/** Scrolls the page to `top`, instantly. */
export const scrollPageTo = (top: number): void => {
  if (bodyScrolls()) document.body.scrollTo({ top, behavior: "instant" });
  else window.scrollTo({ top, behavior: "instant" });
};

/** Calls `listener` whenever the page scrolls; returns the function that stops it. */
export function onPageScroll(listener: () => void): () => void {
  const target: Window | HTMLElement = bodyScrolls() ? document.body : window;
  target.addEventListener("scroll", listener, { passive: true });
  return () => target.removeEventListener("scroll", listener);
}
