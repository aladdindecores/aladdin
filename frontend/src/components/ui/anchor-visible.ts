/**
 * Whether an anchor (a menu's trigger) is still inside the visible area: the window, minus a bar pinned to its top (the
 * topbar), and inside the box of every scrolling ancestor. A menu that follows its trigger closes once this is false, so it
 * never hangs over unrelated content or rises over the search bar.
 */
export function anchorVisible(anchor: Element): boolean {
  const at = anchor.getBoundingClientRect();
  let top = 0;
  for (const bar of Array.from(document.querySelectorAll("header"))) {
    const position = getComputedStyle(bar).position;
    const box = bar.getBoundingClientRect();
    if ((position === "sticky" || position === "fixed") && box.top <= 1 && box.bottom > 0 && !bar.contains(anchor)) top = Math.max(top, box.bottom);
  }
  let bottom = window.innerHeight;
  for (let el = anchor.parentElement; el && el !== document.body; el = el.parentElement) {
    if (getComputedStyle(el).overflowY === "visible") continue;
    const box = el.getBoundingClientRect();
    top = Math.max(top, box.top);
    bottom = Math.min(bottom, box.bottom);
  }
  return at.top > top && at.top < bottom;
}
