import { UserIcon } from "@/components/ui/icons";
import type { SectionedSection } from "@/features/showroom-shell/sectioned-sidebar";
import { isMarketplacePreviewEnabled } from "@/lib/env";

/** The "My account" section every account's sidebar carries. Addresses follows the Marketplace release flag (closed = no page). */
export function accountSection(ar: boolean): SectionedSection {
  const items = [{ href: "/home/profile", label: ar ? "الملف الشخصي" : "Profile" }];
  if (isMarketplacePreviewEnabled()) items.push({ href: "/home/addresses", label: ar ? "العناوين" : "Addresses" });
  return { id: "my-account", Icon: UserIcon, title: ar ? "حسابي" : "My account", items };
}
