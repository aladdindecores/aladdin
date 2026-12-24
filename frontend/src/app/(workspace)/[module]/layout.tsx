import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { ModuleLayout } from "@/features/workspace/module-layout";
import { orgTypeOfModule } from "@/lib/workspace/showroom-routes";
import { requireShowroomContext } from "@/features/showroom-shell/context";

export const dynamic = "force-dynamic";

/**
 * The Supplier, Manufacturer, Importer, Engineer and Contractor modules (ADR-0045) share this one route tree: a tree each
 * multiplied the server bundle past the Worker memory limit. The segment is the first one of the address, so anything that
 * is not one of the five (or `showroom`) answers 404. A type that needs its own page gets a static folder (`supplier/...`) with a layout
 * that renders `ModuleLayout`; Next prefers the static page over this one.
 */
export default async function ModuleRootLayout({ children, params }: { children: ReactNode; params: Promise<{ module: string }> }) {
  const segment = (await params).module;
  // My products and My offers live only here, so this tree serves a Showroom for them too. Its shell is the `(workspace)`
  // layout above; any other account type is sent to the same page of its own module by the guard.
  if (segment === "showroom") {
    await requireShowroomContext();
    return <>{children}</>;
  }
  const orgType = orgTypeOfModule(segment);
  if (!orgType) notFound();
  return <ModuleLayout orgType={orgType}>{children}</ModuleLayout>;
}
