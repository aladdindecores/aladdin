import { BusinessCompletionCard } from "@/features/profile/business-completion-card";
import { BusinessProfile } from "@/features/profile/business-profile";
import { moduleBase } from "@/lib/workspace/module-base";
import { loadBusinessAccount } from "@/server/queries/business-account";
import SettingsPage from "../settings/page";

export const dynamic = "force-dynamic";

/** `/<type>/profile`: the business profile for the account that manages the business; the settings page for anyone else. */
export default async function AccountProfilePage(props: Parameters<typeof SettingsPage>[0]) {
  const account = await loadBusinessAccount();
  if (!account) return <SettingsPage {...props} />;
  return (
    <>
      <BusinessCompletionCard />
      <BusinessProfile account={account} settingsHref={`${await moduleBase()}/settings`} />
    </>
  );
}
