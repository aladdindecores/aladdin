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
