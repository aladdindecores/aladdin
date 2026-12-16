import type { ReactNode } from "react";
import { ModuleLayout } from "@/features/workspace/module-layout";

export const dynamic = "force-dynamic";

/** The Contractor module (ADR-0045): the business workspace (`contractor_company`) behind the Contractor account. */
export default function ContractorLayout({ children }: { children: ReactNode }) {
  return <ModuleLayout orgType="contractor_company">{children}</ModuleLayout>;
}
