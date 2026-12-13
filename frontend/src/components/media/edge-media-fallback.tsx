"use client";

import { useEffect } from "react";
import { edgeFallback } from "@/lib/storage/edge-fallback";

/** Swaps one failed edge image to the application URL; false when it is not an edge image. */
function recover(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLImageElement)) return false;
  const fallback = edgeFallback(target.currentSrc || target.src);
  if (!fallback) return false;
  target.removeAttribute("srcset");
  target.src = fallback.src;
  return true;
}

/**
 * One listener for every private image and file link, mounted in the root layout.
 * The capture phase runs before a component's own `onError`, so a recovered image is not reported as broken;
 * if the application URL fails too, that error reaches the component as usual.
 */
export function EdgeMediaFallback() {
  useEffect(() => {
    const onError = (event: Event) => {
      if (recover(event.target)) event.stopImmediatePropagation();
    };
    const onActivate = (event: Event) => {
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement)) return;
      const fallback = edgeFallback(link.href);
      // A few seconds early, so the ticket cannot run out between the click and the request.
      if (fallback && Date.now() > fallback.expiresAt - 5_000) link.href = fallback.src;
    };
    window.addEventListener("error", onError, true);
    window.addEventListener("click", onActivate, true);
    window.addEventListener("auxclick", onActivate, true);
    window.addEventListener("contextmenu", onActivate, true);
    // Images that failed before this listener existed.
    for (const image of Array.from(document.querySelectorAll("img"))) if (image.complete && image.naturalWidth === 0) recover(image);
    return () => {
      window.removeEventListener("error", onError, true);
      window.removeEventListener("click", onActivate, true);
      window.removeEventListener("auxclick", onActivate, true);
      window.removeEventListener("contextmenu", onActivate, true);
    };
  }, []);
  return null;
}
