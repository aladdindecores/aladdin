import { CompleteProfileCard } from "@/features/profile/complete-profile-card";
import { moduleBase } from "@/lib/workspace/module-base";
import { loadMyProfileCompletion, type ProfileCompletionItem } from "@/server/queries/profile-identity";

/** The items only a business account's completion can name (the fifth, `organization_activities`, is shared with older formulas). */
const BUSINESS_ITEMS: readonly ProfileCompletionItem[] = ["business_name", "business_logo", "business_phone", "business_address", "organization_activities"];

/**
 * The completion card of a business account (home and profile of every business type). The percentage is the database's, never
 * derived here. Someone who works in a business without managing it gets a person's formula back from the database: none of
 * its items are a business's, so nothing is drawn for them.
 */
export async function BusinessCompletionCard() {
  const completion = await loadMyProfileCompletion();
  if (!completion || completion.percent >= 100) return null;
  const missing = completion.missing.filter((item) => BUSINESS_ITEMS.includes(item));
  if (missing.length === 0 || missing.length !== completion.missing.length) return null;
  return <CompleteProfileCard completion={{ ...completion, missing }} moduleRoot={await moduleBase()} />;
}
