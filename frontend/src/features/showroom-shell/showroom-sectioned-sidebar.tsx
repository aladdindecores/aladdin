"use client";

import type { SidebarMode } from "@/lib/ui/sidebar-mode";
import { useI18n } from "@/lib/i18n/context";
import { BarChartIcon, GlobeIcon, PackageIcon, SettingsIcon, ShoppingBagIcon, StorefrontIcon, TargetIcon, UsersIcon } from "@/components/ui/icons";
import { SectionedSidebar, type SectionedSection } from "./sectioned-sidebar";
import { activeShowroomItem, showroomNavigation } from "./navigation";
import { accountSection } from "@/features/profile/account-section";

/** One distinct glyph per group, so no two rail icons look alike. */
const GROUP_ICONS: Record<string, SectionedSection["Icon"]> = {
  Purchasing: ShoppingBagIcon,
  Sales: TargetIcon,
  Products: PackageIcon,
  Marketplace: StorefrontIcon,
  Network: GlobeIcon,
  Team: UsersIcon,
  "Business management": BarChartIcon,
};

/**
 * The Showroom's (and every business sub-account's) navigation drawn in the shared sectioned sidebar: the
 * unlabeled first group is the Home link, every other capability-filtered group becomes a section.
 */
export function ShowroomSectionedSidebar({ initialMode, capabilities, mobileOpen, onCloseMobile, accountBase = "/home" }: {
  initialMode: SidebarMode;
  capabilities: readonly string[];
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  /** Where this account's profile and addresses live: its module for a business account (the address bar cannot say on a /home page). */
  accountBase?: string;
}) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const groups = showroomNavigation(capabilities);
  const homeGroup = groups.find((g) => !g.label.en);
  const homeItem = homeGroup?.items[0];
  const settings = groups.flatMap((g) => g.items).find((item) => item.id === "settings");
  const sections: SectionedSection[] = groups
    .filter((g) => g !== homeGroup)
    .map((g, index) => ({
      id: `g${index}`,
      Icon: GROUP_ICONS[g.label.en] ?? g.items[0]!.Icon,
      title: ar ? g.label.ar : g.label.en,
      items: g.items.filter((item) => item.id !== "settings").map((item) => ({ href: item.href, label: ar ? item.label.ar : item.label.en, exact: item.exact })),
    }))
    .filter((section) => section.items.length > 0);
  const account = accountSection(ar, accountBase);
  sections.push(account);
  // Settings is its own door, never buried in a group.
  if (settings) sections.push({ id: "settings", Icon: SettingsIcon, title: ar ? settings.label.ar : settings.label.en, items: [{ href: settings.href, label: ar ? settings.label.ar : settings.label.en }] });
  const everyItem = groups.flatMap((g) => g.items);

  return (
    <SectionedSidebar
      initialMode={initialMode}
      mobileOpen={mobileOpen}
      onCloseMobile={onCloseMobile}
      capabilities={capabilities}
      groups={groups}
      sections={sections}
      home={homeItem ? { href: homeItem.href, label: ar ? homeItem.label.ar : homeItem.label.en } : undefined}
      locate={(pathname, search) => account.items.find((i) => i.href === pathname)?.href ?? activeShowroomItem(pathname, search, everyItem)?.href ?? null}
      ariaShortcuts={ar ? "اختصارات" : "Shortcuts"}
    />
  );
}
