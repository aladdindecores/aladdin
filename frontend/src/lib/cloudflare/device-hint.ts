/**
 * Which Landing layout a request needs: the phone one or the desktop one.
 *
 * Why: the Landing used to ship BOTH layouts in every response and hide one with CSS at 700 px (about 200 KB of HTML, 36 images and
 * every section twice, hydrated twice: PageSpeed 2026-12-21). The Worker (`cloudflare/worker.ts`) now decides once, from the request,
 * and hands the app a header so it renders only the layout the visitor will see.
 *
 * What it is NOT: a viewport measurement. A desktop browser narrowed below 700 px keeps the desktop layout, and a phone turned sideways
 * keeps the phone layout. The page that is sent is the only one there is, so it is never hidden by the old CSS breakpoint.
 *
 * The header is set by the Worker for `GET /` and removed from every other request, so a visitor cannot choose a layout by sending it.
 * The app treats a missing or unknown value as "unknown" and renders both layouts, exactly as before (local dev, direct origin, tests).
 */

/** Request header the Worker sets for the app. */
export const DEVICE_HEADER = "x-aladdin-device";

export type DeviceClass = "mobile" | "desktop";

/** Phones only. Tablets (an Android tablet has no "Mobile" token; an iPad says "Macintosh") get the desktop layout. */
const PHONE_USER_AGENT = /Mobi|iPhone|iPod|Windows Phone|BlackBerry|Opera Mini/i;

/** `Sec-CH-UA-Mobile` (sent by Chromium browsers on HTTPS) wins; the User-Agent covers Safari and Firefox. */
export function deviceClass(headers: Headers): DeviceClass {
  const hint = headers.get("sec-ch-ua-mobile");
  if (hint === "?1") return "mobile";
  if (hint === "?0") return "desktop";
  return PHONE_USER_AGENT.test(headers.get("user-agent") ?? "") ? "mobile" : "desktop";
}

/** What the app received: a known class, or `undefined` for anything else. */
export function parseDeviceHeader(value: string | null | undefined): DeviceClass | undefined {
  return value === "mobile" || value === "desktop" ? value : undefined;
}

/**
 * The request the app should see: for `GET /` the header carries the visitor's class; for any other request a header sent by the client
 * is removed. The same request is returned when nothing has to change.
 */
export function withDeviceHint(request: Request): Request {
  const isLanding = request.method === "GET" && new URL(request.url).pathname === "/";
  if (!isLanding && !request.headers.has(DEVICE_HEADER)) return request;
  const headers = new Headers(request.headers);
  if (isLanding) headers.set(DEVICE_HEADER, deviceClass(request.headers));
  else headers.delete(DEVICE_HEADER);
  return new Request(request, { headers });
}
