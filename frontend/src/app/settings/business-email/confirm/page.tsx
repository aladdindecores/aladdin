import { redirect } from "next/navigation";
import { getSessionIdentity } from "@/server/auth/session";
import { moduleBase } from "@/lib/workspace/module-base";

export const dynamic = "force-dynamic";

/**
 * `/settings/business-email/confirm?token=...`: the address written in the business e-mail message. The message cannot know which
 * kind of business will open it, so this only leads to the page inside that business's own module. It reads and writes nothing.
 */
export default async function BusinessEmailLinkPage({ searchParams }: { searchParams: Promise<{ token?: string | string[] }> }) {
  const raw = (await searchParams).token;
  const token = encodeURIComponent(typeof raw === "string" ? raw : "");
  if (!(await getSessionIdentity())) redirect(`/auth/sign-in?next=${encodeURIComponent(`/settings/business-email/confirm?token=${token}`)}`);
  const base = await moduleBase();
  // an account with no business has nothing to confirm
  redirect(base === "/home" ? base : `${base}/settings/business-email?token=${token}`);
}
