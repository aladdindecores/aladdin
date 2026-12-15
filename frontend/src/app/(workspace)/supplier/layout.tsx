import type { ReactNode } from "react";
import { ModuleLayout } from "@/features/workspace/module-layout";

export const dynamic = "force-dynamic";

/** The Supplier module (ADR-0045). */
export default function SupplierLayout({ children }: { children: ReactNode }) {
  return <ModuleLayout orgType="supplier">{children}</ModuleLayout>;
}
