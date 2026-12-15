import type { ReactNode } from "react";
import { redirect } from "next/navigation";
import { loadRequestWorkspaceContext } from "@/server/queries/request-workspace";
import { businessHomeFor } from "@/lib/workspace/model";
import B2BLayout from "@/app/(workspace)/b2b/layout";

export const dynamic = "force-dynamic";

/**
 * The Supplier module (ADR-0045): the workspace shell and every page of a Supplier, on its own /supplier address.
 * Another account type that arrives here is sent to its own home; the shell itself is the one the other business
 * accounts use under /b2b until their modules exist.
 */
export default async function SupplierLayout({ children }: { children: ReactNode }) {
  const workspace = await loadRequestWorkspaceContext();
  if (workspace.active && workspace.active.orgType !== "supplier") redirect(businessHomeFor(workspace.active.orgType));
  return B2BLayout({ children });
}
