import type { ReactNode } from "react";
import { requireShowroomContext } from "@/features/showroom-shell/context";

export const dynamic = "force-dynamic";

/** Access guard for the Showroom module. Its shell is drawn by the `(workspace)` layout above (ShowroomDealerFrame). */
export default async function ShowroomLayout({ children }: { children: ReactNode }) {
  await requireShowroomContext();
  return <>{children}</>;
}
