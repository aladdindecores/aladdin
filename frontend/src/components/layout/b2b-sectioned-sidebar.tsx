"use client";

import { useI18n } from "@/lib/i18n/context";
import { accountSection } from "@/features/profile/account-section";
import { SettingsIcon, TruckIcon } from "@/components/ui/icons";
import { allowedNavSections } from "@/lib/nav/modules";
import type { CommerceStance } from "@/lib/workspace/supply-side";
import type { SidebarMode } from "@/lib/ui/sidebar-mode";
import { SectionedSidebar, type SectionedSection } from "@/features/showroom-shell/sectioned-sidebar";
import { GROUP_ICON, itemFor, sectionLabelKey, useNavBase } from "@/components/layout/workspace-nav";

/**
 * The B2B workspace's navigation in the one sidebar every account shares. The capability-derived sections
 * (`allowedNavSections`) keep their order and gating; only the drawing is the shared one: Home is the top
 * link, every other section is a rail icon that opens its modules on a timeline.
 */
export function B2BSectionedSidebar({ initialMode, allowed, stance = "buyer", accountBase = "/home" }: {
  initialMode: SidebarMode;
  allowed: readonly string[];
  stance?: CommerceStance;
  /** Where this account's profile and addresses live: its module for a business account (the address bar cannot say on a /home page). */
  accountBase?: string;
}) {
  const { t, locale } = useI18n();
  const navBase = useNavBase();
  const parts = allowedNavSections(allowed, stance);
  const home = parts.find((p) => p.section === "overview")?.keys[0];
  const homeItem = home ? itemFor(home, stance, navBase) : null;
  const sections: SectionedSection[] = parts
    .filter((p) => p.section !== "overview")
    .map((p) => ({ ...p, keys: p.keys.filter((k) => k !== "settings") }))
    .filter((p) => p.keys.length > 0)
    .map((p) => {
      const items = p.keys.map((key) => {
        const item = itemFor(key, stance, navBase);
        return { href: item.href, label: t(item.key), exact: item.exact };
      });
      const labelKey = sectionLabelKey(p.section, stance);
      return {
        id: p.section,
        Icon: (GROUP_ICON[p.section] ?? (p.section === "supply" ? TruckIcon : itemFor(p.keys[0]!, stance, navBase).Icon)) as SectionedSection["Icon"],
        title: labelKey ? t(labelKey) : t(itemFor(p.keys[0]!, stance, navBase).key),
        items,
      };
    });

  const settings = parts.some((p) => p.keys.includes("settings")) ? itemFor("settings", stance, navBase) : null;
  sections.push(accountSection(locale === "ar", accountBase));
  // Settings is its own door, never buried in a group.
  if (settings) sections.push({ id: "settings", Icon: SettingsIcon, title: t(settings.key), items: [{ href: settings.href, label: t(settings.key) }] });
  return (
    <SectionedSidebar
      initialMode={initialMode}
      pointsHref={`${accountBase}/points`}
      groups={[]}
      sections={sections}
      home={homeItem ? { href: homeItem.href, label: t(homeItem.key) } : undefined}
      ariaShortcuts={t("nav.shortcuts") === "nav.shortcuts" ? "Shortcuts" : t("nav.shortcuts")}
    />
  );
}
