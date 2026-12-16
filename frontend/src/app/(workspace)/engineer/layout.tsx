import type { ReactNode } from "react";
import { ModuleLayout } from "@/features/workspace/module-layout";

export const dynamic = "force-dynamic";

/** The Engineer module (ADR-0045): the business workspace (`design_office`) behind the Engineer account. */
export default function EngineerLayout({ children }: { children: ReactNode }) {
  return <ModuleLayout orgType="design_office">{children}</ModuleLayout>;
}
