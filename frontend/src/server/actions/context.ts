"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { BRANCH_COOKIE } from "@/lib/workspace/model";
import { moduleBase } from "@/lib/workspace/module-base";

const ONE_YEAR = 60 * 60 * 24 * 365;

/**
 * Records the caller's preferred active branch in a cookie. This is a UI preference only — it grants NO authority.
 * Every read/write is still RLS-scoped and the RPCs re-check branch access.
 */
export async function selectBranch(branchId: string): Promise<void> {
  const b2b = await moduleBase();
  const store = await cookies();
  if (branchId === "all") {
    store.delete(BRANCH_COOKIE);
  } else {
    store.set(BRANCH_COOKIE, branchId, { path: "/", maxAge: ONE_YEAR, sameSite: "lax" });
  }
  revalidatePath(b2b, "layout");
}
