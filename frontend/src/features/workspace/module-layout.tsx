import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { loadRequestWorkspaceContext } from "@/server/queries/request-workspace";
import { businessHomeFor } from "@/lib/workspace/model";
import B2BLayout from "@/app/(workspace)/_shared/layout";

/**
 * The layout of a business account's own module (ADR-0045): the workspace shell and every page of that account type on its
 * own address. Another account type that arrives here is sent to its own home; the shell itself is the one the business
 * accounts share under /b2b until the last module has moved.
 */
export async function ModuleLayout({ orgType, children }: { orgType: string; children: ReactNode }) {
  const workspace = await loadRequestWorkspaceContext();
  if (workspace.active && workspace.active.orgType !== orgType) redirect(businessHomeFor(workspace.active.orgType));
  return B2BLayout({ children });
}
