import "server-only";
import { accountBaseFor } from "@/lib/workspace/model";
import { moduleBase } from "@/lib/workspace/module-base";
import { loadRequestWorkspaceContext } from "@/server/queries/request-workspace";

/** `accountBaseFor` for the current request. Unlike `moduleBase`, which answers for the business being worked in. */
export async function accountBase(): ReturnType<typeof moduleBase> {
  const { entries } = await loadRequestWorkspaceContext();
  return accountBaseFor(entries, await moduleBase());
}
