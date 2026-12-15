import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { loadRequestWorkspaceContext } from "@/server/queries/request-workspace";
import { isShowroomDealerOrg } from "@/features/showroom-shell/workspace-model";
import { showroomAddressOf } from "@/lib/workspace/showroom-routes";

/**
 * A Showroom has no /b2b address for a module it owns (ADR-0045): an old link, or a redirect after a form, lands on the
 * /showroom one. This is a template, not the layout: a layout stays mounted while the user moves between /b2b pages, so
 * only a template runs again on every navigation (a link from one /b2b page to another must be caught too).
 */
export default async function B2BTemplate({ children }: { children: ReactNode }) {
  const workspace = await loadRequestWorkspaceContext();
  if (workspace.active && isShowroomDealerOrg(workspace.active.orgType)) {
    const own = showroomAddressOf((await headers()).get("x-aladdin-path"));
    if (own) redirect(own);
  }
  return <>{children}</>;
}
