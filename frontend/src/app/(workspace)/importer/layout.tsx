import type { ReactNode } from "react";
import { ModuleLayout } from "@/features/workspace/module-layout";

export const dynamic = "force-dynamic";

/** The Importer module (ADR-0045). */
export default function ImporterLayout({ children }: { children: ReactNode }) {
  return <ModuleLayout orgType="importer">{children}</ModuleLayout>;
}
