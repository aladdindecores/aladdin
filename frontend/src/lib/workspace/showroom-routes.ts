/** The business accounts that work under their own module address (ADR-0045), by organization type; a Showroom works under /showroom. */
export const OWN_MODULES = {
  supplier: "/supplier",
  manufacturer: "/manufacturer",
  importer: "/importer",
  // The business workspaces behind the Engineer and the Contractor accounts.
  engineer: "/engineer",
  contractor: "/contractor",
} as const;
export type OwnModulePrefix = (typeof OWN_MODULES)[keyof typeof OWN_MODULES];
export const OWN_MODULE_PREFIXES: readonly OwnModulePrefix[] = Object.values(OWN_MODULES);

/** The module prefix of an organization type, or null for a Showroom (/showroom) or an organization type with no module. */
export function ownModuleOf(orgType: string | null | undefined): OwnModulePrefix | null {
  return orgType && Object.hasOwn(OWN_MODULES, orgType) ? OWN_MODULES[orgType as keyof typeof OWN_MODULES] : null;
}

/** The pages every business module has, by first path segment. */
const MODULE_PAGES = new Set([
  "activity", "addresses", "catalog", "customers", "follow-ups", "jobs", "leads", "my-offers", "my-products", "offers", "orders",
  "organization", "points", "profile", "projects", "quotations", "reports", "rfqs", "saved", "settings", "technicians", "verification",
]);

/**
 * Where an account of this type belongs when it opens a `/showroom` address (an old link or bookmark): the same page of its
 * own module, or the module's home when it has no such page. `path` is the requested path with its query.
 */
export function moduleEquivalentOf(path: string | null | undefined, orgType: string | null | undefined): string {
  const own = ownModuleOf(orgType);
  if (!own) return orgType === "showroom_dealer" ? "/showroom/home" : "/home";
  const match = /^\/showroom(\/[^?#]*)?(\?[^#]*)?$/.exec(path ?? "");
  const rest = match?.[1] ?? "";
  const [first = ""] = rest.slice(1).split("/");
  // A contractor owns no products.
  const missing = !MODULE_PAGES.has(first) || (orgType === "contractor" && (first === "my-products" || first === "my-offers"));
  return missing || rest.includes("..") ? own : `${own}${rest}${match?.[2] ?? ""}`;
}

/** Every module's root: the places a cache path or a link may need to cover when the acting account's module is not known. */
export const MODULE_ROOTS: readonly string[] = ["/showroom", ...OWN_MODULE_PREFIXES];

/** `allModulePaths("/settings")` -> `/showroom/settings`, `/supplier/settings`, ... */
export const allModulePaths = (path: string): string[] => MODULE_ROOTS.map((root) => `${root}${path}`);

/** The organization type served at a module's first path segment (`supplier` -> `supplier`), or null for any other segment. */
export function orgTypeOfModule(segment: string): keyof typeof OWN_MODULES | null {
  return Object.hasOwn(OWN_MODULES, segment) && OWN_MODULES[segment as keyof typeof OWN_MODULES] === `/${segment}`
    ? (segment as keyof typeof OWN_MODULES)
    : null;
}
