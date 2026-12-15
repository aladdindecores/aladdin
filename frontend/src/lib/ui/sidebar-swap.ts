import { flushSync } from "react-dom";

/**
 * Every change of a workspace sidebar's width goes through here (the toggle button, a hover that opens or closes it).
 *
 * The page beside the sidebar changes width with it, and animating that width re-flows the cards every frame (they jump between column
 * counts). A view transition swaps the old layout for the new one instead: each card on screen gets its own name, so the browser slides it
 * from its old place to its new one, while the header and the sidebar are named too so they are drawn ABOVE the sliding cards (an unnamed
 * element is part of the page underneath them, and the cards would travel over it).
 *
 * While it runs, `<html data-sidebar-swap>` is set: CSS stops the sidebar's own slot animating (that per-frame re-flow is what this
 * replaces) and a sidebar that animates its width in JS reads `isSidebarSwapping()` to jump to the end value instead.
 * Without view transitions, or with reduced motion, `update` just runs.
 */
type Doc = Document & { startViewTransition?: (update: () => void) => { finished: Promise<unknown> } };

const SWAP_ATTRIBUTE = "data-sidebar-swap";

export function isSidebarSwapping(): boolean {
  return typeof document !== "undefined" && document.documentElement.hasAttribute(SWAP_ATTRIBUTE);
}

let running = false;

export function swapSidebar(update: () => void): void {
  const doc = document as Doc;
  // A second change while one is still sliding just applies: stacking transitions is what made hovering feel stuck.
  if (running || !doc.startViewTransition || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    update();
    return;
  }
  document.documentElement.setAttribute(SWAP_ATTRIBUTE, "");
  // Every page body is covered: the B2B/Personal shells (`.workspace-body`) and the Showroom/Installer shells (a plain <main>).
  // Only the outermost card or panel is named, so a card inside a panel travels with it.
  const found = [...document.querySelectorAll<HTMLElement>(".workspace-body article, main article, main section")];
  const cards = found
    .filter((el) => !found.some((other) => other !== el && other.contains(el)))
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return r.bottom > 0 && r.top < window.innerHeight && r.width > 0;
    })
    .slice(0, 16);
  cards.forEach((el, i) => el.style.setProperty("view-transition-name", `sidebar-card-${i}`));
  const fixed: [HTMLElement | null, string][] = [
    [document.querySelector<HTMLElement>("header[data-app-header]"), "sidebar-swap-header"],
    [document.querySelector<HTMLElement>("[data-preview-sidebar], [data-shell-sidebar]"), "sidebar-swap-panel"],
  ];
  for (const [el, name] of fixed) el?.style.setProperty("view-transition-name", name);
  running = true;
  void doc.startViewTransition(() => flushSync(update)).finished.catch(() => undefined).finally(() => {
    running = false;
    document.documentElement.removeAttribute(SWAP_ATTRIBUTE);
    cards.forEach((el) => el.style.removeProperty("view-transition-name"));
    for (const [el] of fixed) el?.style.removeProperty("view-transition-name");
  });
}
