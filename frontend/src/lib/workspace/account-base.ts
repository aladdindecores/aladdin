import "server-only";
import { personalEntry } from "@/lib/workspace/model";
import { moduleBase } from "@/lib/workspace/module-base";
import { loadRequestWorkspaceContext } from "@/server/queries/request-workspace";

/**
 * Where the caller's own account pages live. A person (an employee included) keeps `/home`; a business-only account's pages
 * are its module's (`/showroom`, `/supplier`, ...). Unlike `moduleBase`, which answers for the business being worked in.
 */
export async function accountBase(): ReturnType<typeof moduleBase> {
  const { entries } = await loadRequestWorkspaceContext();
  return personalEntry(entries) ? "/home" : moduleBase();
}
