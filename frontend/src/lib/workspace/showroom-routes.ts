/**
 * The business modules a Showroom opens on its own /showroom address (ADR-0045). The pages are still shared with the
 * other business accounts under /b2b until each gets its own module; a Showroom that arrives on the /b2b address of one
 * of them (an old link, a redirect after saving a form) is sent to the /showroom address of the same page.
 */
export const SHOWROOM_MODULES = [
  "rfqs",
  "quotations",
  "orders",
  "customers",
  "leads",
  "follow-ups",
  "suppliers",
  "technicians",
  "jobs",
  "organization",
  "projects",
  "reports",
  "activity",
  "points",
  // The same pages already live under /showroom (the Showroom suite), so /b2b only forwards to them.
  "catalog",
  "offers",
  "saved",
  "settings",
] as const;

/**
 * A Supplier works under /supplier (ADR-0045): every /b2b address, the dashboard included, has the same /supplier one.
 * `/b2b/rfqs/123?view=sent` -> `/supplier/rfqs/123?view=sent`.
 */
export function supplierAddressOf(pathAndQuery: string | null | undefined): string | null {
  const match = /^\/b2b(\/[^?#]*)?([?#].*)?$/.exec(pathAndQuery ?? "");
  if (!match) return null;
  return `/supplier${match[1] === "/" ? "" : (match[1] ?? "")}${match[2] ?? ""}`;
}

/** The address an account type owns for a /b2b address, or null when it has none (it stays on /b2b). */
export function ownAddressOf(orgType: string | null | undefined, pathAndQuery: string | null | undefined): string | null {
  if (orgType === "showroom_dealer") return showroomAddressOf(pathAndQuery);
  if (orgType === "supplier") return supplierAddressOf(pathAndQuery);
  return null;
}

/** `/b2b/rfqs/123?view=sent` -> `/showroom/rfqs/123?view=sent`; null for anything that has no /showroom address. */
export function showroomAddressOf(pathAndQuery: string | null | undefined): string | null {
  const match = /^\/b2b\/([^/?#]+)(.*)$/.exec(pathAndQuery ?? "");
  const [, module, rest] = match ?? [];
  if (!module || !(SHOWROOM_MODULES as readonly string[]).includes(module)) return null;
  return `/showroom/${module}${rest ?? ""}`;
}
