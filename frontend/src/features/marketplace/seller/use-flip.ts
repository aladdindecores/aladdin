import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Smooth reordering: after every render whose `order` changed, each child of the list (marked `data-flip`) slides from
 * where it was to where it is now. Skipped when the visitor prefers reduced motion.
 */
export function useFlip(list: RefObject<HTMLElement | null>, order: string) {
  const before = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const next = new Map<string, DOMRect>();
    for (const child of Array.from(el.querySelectorAll<HTMLElement>("[data-flip]"))) {
      const key = child.dataset.flip!;
      const box = child.getBoundingClientRect();
      next.set(key, box);
      const old = before.current.get(key);
      if (!reduce && old && typeof child.animate === "function" && (old.left !== box.left || old.top !== box.top)) {
        child.animate(
          [{ transform: `translate(${old.left - box.left}px, ${old.top - box.top}px)` }, { transform: "translate(0, 0)" }],
          { duration: 260, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
        );
      }
    }
    before.current = next;
  }, [list, order]);
}

let blank: HTMLImageElement | null = null;
// Loaded as soon as the module is: an image that is not decoded yet is ignored by setDragImage, and the very first drag showed the browser's own ghost.
/** A 1px transparent drag image: the tile itself slides through the grid while it is dragged, instead of a faded ghost. */
export function blankDragImage(): HTMLImageElement {
  if (!blank) {
    blank = new Image();
    blank.src = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  }
  return blank;
}
if (typeof window !== "undefined") blankDragImage();
