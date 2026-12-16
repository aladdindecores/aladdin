import type { ReactNode } from "react";
import { ModuleLayout } from "@/features/workspace/module-layout";

export const dynamic = "force-dynamic";

/** The Manufacturer module (ADR-0045). */
export default function ManufacturerLayout({ children }: { children: ReactNode }) {
  return <ModuleLayout orgType="manufacturer">{children}</ModuleLayout>;
}
