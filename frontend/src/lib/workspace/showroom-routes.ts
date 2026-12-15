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

/** The business accounts that work under their own module address instead of /b2b (ADR-0045), by organization type. */
export const OWN_MODULES = {
  supplier: "/supplier",
  manufacturer: "/manufacturer",
  importer: "/importer",
  // The business workspaces behind the Engineer and the Contractor accounts.
  design_office: "/engineer",
  contractor_company: "/contractor",
} as const;
export type OwnModulePrefix = (typeof OWN_MODULES)[keyof typeof OWN_MODULES];
export const OWN_MODULE_PREFIXES: readonly OwnModulePrefix[] = Object.values(OWN_MODULES);

/** The module prefix of an organization type, or null when it still works under /b2b. */
export function ownModuleOf(orgType: string | null | undefined): OwnModulePrefix | null {
  return orgType && Object.hasOwn(OWN_MODULES, orgType) ? OWN_MODULES[orgType as keyof typeof OWN_MODULES] : null;
}

/**
 * Every /b2b address, the dashboard included, has the same address under the module: `/b2b/rfqs/123?view=sent` ->
 * `/supplier/rfqs/123?view=sent`. Null for anything that is not a /b2b address.
 */
export function moduleAddressOf(prefix: OwnModulePrefix, pathAndQuery: string | null | undefined): string | null {
  const match = /^\/b2b(\/[^?#]*)?([?#].*)?$/.exec(pathAndQuery ?? "");
  if (!match) return null;
  return `${prefix}${match[1] === "/" ? "" : (match[1] ?? "")}${match[2] ?? ""}`;
}

export const supplierAddressOf = (pathAndQuery: string | null | undefined) => moduleAddressOf("/supplier", pathAndQuery);

/** The address an account type owns for a /b2b address, or null when it has none. */
export function ownAddressOf(orgType: string | null | undefined, pathAndQuery: string | null | undefined): string | null {
  if (orgType === "showroom_dealer") return pathAndQuery?.replace(/[?#].*$/, "") === "/b2b" ? "/showroom/home" : showroomAddressOf(pathAndQuery);
  const prefix = ownModuleOf(orgType);
  return prefix ? moduleAddressOf(prefix, pathAndQuery) : null;
}

/** `/b2b/rfqs/123?view=sent` -> `/showroom/rfqs/123?view=sent`; null for anything that has no /showroom address. */
export function showroomAddressOf(pathAndQuery: string | null | undefined): string | null {
  const match = /^\/b2b\/([^/?#]+)(.*)$/.exec(pathAndQuery ?? "");
  const [, module, rest] = match ?? [];
  if (!module || !(SHOWROOM_MODULES as readonly string[]).includes(module)) return null;
  return `/showroom/${module}${rest ?? ""}`;
}

/** Every module's root: the places a cache path or a link may need to cover when the acting account's module is not known. */
export const MODULE_ROOTS: readonly string[] = ["/showroom", ...OWN_MODULE_PREFIXES];

/** `allModulePaths("/settings")` -> `/showroom/settings`, `/supplier/settings`, ... */
export const allModulePaths = (path: string): string[] => MODULE_ROOTS.map((root) => `${root}${path}`);
