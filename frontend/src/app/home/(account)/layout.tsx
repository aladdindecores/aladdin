import type { ReactNode } from "react";
import { AccountMenu } from "@/features/profile/account-menu";
import { userFacingEmail } from "@/lib/auth/craftsman-login-alias";
import { accountBase } from "@/lib/workspace/account-base";
import { getCurrentUser } from "@/server/auth/session";
import { loadPersonalHome } from "@/server/queries/personal-home";
import { loadMyIdentity, loadMyProfileCompletion } from "@/server/queries/profile-identity";

export const dynamic = "force-dynamic";

/**
 * The account frame of a personal (consumer) account, Noon style: the account menu stays put and only the body beside it changes
 * as the menu moves between Profile (`/home/profile`) and Addresses (`/home/addresses`), each its own URL. Every other kind of
 * account (the engineer, the installer, a professional) keeps its own page without the menu.
 */
export default async function AccountLayout({ children }: { children: ReactNode }) {
  const home = await loadPersonalHome();
  // a business account only reaches this frame from checkout; the menu's profile and address links are a person's
  if (!home || home.variant !== "consumer" || (await accountBase()) !== "/home") return children;
  const [identity, completion, authUser] = await Promise.all([loadMyIdentity(), loadMyProfileCompletion(), getCurrentUser()]);
  return (
    <div className="grid items-start gap-lg desktop:grid-cols-[19rem_minmax(0,1fr)]">
      <AccountMenu
        displayName={identity?.displayName ?? home.displayName}
        // the person's own e-mail, in full (an installer phone account's internal login alias is never shown)
        email={userFacingEmail(authUser?.email) ?? null}
        avatarUrl={identity?.avatarUrl ?? null}
        percent={completion?.percent ?? null}
      />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
