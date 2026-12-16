import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { loadRequestWorkspaceContext } from "@/server/queries/request-workspace";
import { ownAddressOf } from "@/lib/workspace/showroom-routes";

/**
 * A Showroom or a Supplier has no /b2b address for a module it owns (ADR-0045): an old link, or a redirect after a form, lands on the
 * /showroom one. This is a template, not the layout: a layout stays mounted while the user moves between /b2b pages, so
 * only a template runs again on every navigation (a link from one /b2b page to another must be caught too).
 */
export default async function B2BTemplate({ children }: { children: ReactNode }) {
  const workspace = await loadRequestWorkspaceContext();
  if (workspace.active) {
    const own = ownAddressOf(workspace.active.orgType, (await headers()).get("x-aladdin-path"));
    if (own) redirect(own);
  }
  return <>{children}</>;
}
