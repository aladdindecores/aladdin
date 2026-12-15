import "server-only";
import { loadRequestWorkspaceContext } from "@/server/queries/request-workspace";
import { ownModuleOf, type OwnModulePrefix } from "@/lib/workspace/showroom-routes";

/**
 * The address prefix of the module the caller works in (ADR-0045): `/showroom`, `/supplier`, `/manufacturer`, `/importer`,
 * `/engineer` or `/contractor`. Pages and server actions build their links, redirects and cache paths from it, so a
 * Showroom never leaves `/showroom` and a Supplier never leaves `/supplier`. A caller with no business gets `/home`; the module
 * layouts keep such a caller off these pages.
 */
export async function moduleBase(): Promise<"/showroom" | OwnModulePrefix | "/home"> {
  const orgType = (await loadRequestWorkspaceContext()).active?.orgType;
  if (orgType === "showroom_dealer") return "/showroom";
  return ownModuleOf(orgType) ?? "/home";
}
