/**
 * Baseline security headers on every app response, on both hosts (next.config.ts
 * `headers()`). The Cloudflare Worker does not add them by itself.
 *
 * - `X-Frame-Options: SAMEORIGIN`: no other site may frame the app (clickjacking
 *   on Sign In, Server Action forms and the B2B workspace). The app only frames
 *   other sites (the OpenStreetMap embed, Turnstile), never its own pages
 *   cross-origin.
 * - `X-Content-Type-Options: nosniff`: the browser trusts the declared type.
 * - `Cross-Origin-Opener-Policy: same-origin-allow-popups` (PageSpeed best practices, 2026-12-21): a page another site opened
 *   cannot reach back into ours through `window.opener`, while a popup WE open keeps its opener. Not `same-origin`: that would cut
 *   the link to any popup the app opens (a sign-in provider window).
 *
 * Deliberately not here: `Referrer-Policy` (the browser default,
 * `strict-origin-when-cross-origin`, is already right, and media routes send a
 * stricter `no-referrer` of their own) and a Content-Security-Policy (it needs a per-request nonce, so the
X for Next's inline scripts; tracked in the 2026-10-22 audit).
 */
export const SECURITY_HEADERS: readonly { key: string; value: string }[] = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
];

/**
 * Admin View-As responses (/admin/users/[id]/view/**) carry another person's private account data. They are never
 * stored by a shared or browser cache, never indexed, and never leak the URL (which contains the subject's id) as a
 * referrer to another site. The policy is `same-origin`, NOT `no-referrer`: with `no-referrer` browsers send `Origin: null`
 * on same-origin form POSTs, which would break the Return-to-admin form's own Origin check. Applied by next.config.ts `headers()` in ADDITION to SECURITY_HEADERS.
 */
export const VIEW_AS_HEADERS: readonly { key: string; value: string }[] = [
  { key: "Cache-Control", value: "private, no-store, max-age=0" },
  { key: "Pragma", value: "no-cache" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
  { key: "Referrer-Policy", value: "same-origin" },
];
