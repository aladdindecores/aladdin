import { applicationMediaUrl } from "./media-url";
import type { MediaNamespace } from "./provider-types";

/**
 * The application URL behind a ticketed edge URL (`/m/<namespace>/<variant>?t=...`), or null for any other URL.
 * An edge ticket lives 60-120 s, so a lazy image scrolled into view later, or a link clicked later, is refused.
 * The ticket payload only names the object; the application route authorizes the session again on every request.
 */
export function edgeFallback(url: string): { src: string; expiresAt: number } | null {
  try {
    const parsed = new URL(url, "http://local.invalid");
    const namespace = /^\/m\/([a-z_-]+)\/[a-z]+$/.exec(parsed.pathname)?.[1];
    const payload = parsed.searchParams.get("t")?.split(".")[1];
    if (!namespace || !payload) return null;
    const claims = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as Record<string, unknown>;
    const { ns, k, ws, exp } = claims;
    // Object keys are ASCII, so atob's Latin-1 output is exact.
    if (ns !== namespace || typeof k !== "string" || typeof exp !== "number") return null;
    return { src: applicationMediaUrl(ns as MediaNamespace, k, typeof ws === "string" ? ws : null), expiresAt: exp * 1000 };
  } catch {
    return null;
  }
}
