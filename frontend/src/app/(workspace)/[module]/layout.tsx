import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { ModuleLayout } from "@/features/workspace/module-layout";
import { orgTypeOfModule } from "@/lib/workspace/showroom-routes";

export const dynamic = "force-dynamic";

/**
 * The Supplier, Manufacturer, Importer, Engineer and Contractor modules (ADR-0045) share this one route tree: a tree each
 * multiplied the server bundle past the Worker memory limit. The segment is the first one of the address, so anything that
 * is not one of the five answers 404. A type that needs its own page gets a static folder (`supplier/...`) with a layout
 * that renders `ModuleLayout`; Next prefers the static page over this one.
 */
export default async function ModuleRootLayout({ children, params }: { children: ReactNode; params: Promise<{ module: string }> }) {
  const orgType = orgTypeOfModule((await params).module);
  if (!orgType) notFound();
  return <ModuleLayout orgType={orgType}>{children}</ModuleLayout>;
}
