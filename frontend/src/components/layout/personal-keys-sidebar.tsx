"use client";

import { useI18n } from "@/lib/i18n/context";
import { accountSection } from "@/features/profile/account-section";
import type { PersonalNavKey, PersonalNavSection } from "@/lib/nav/personal-modules";
import type { SidebarMode } from "@/lib/ui/sidebar-mode";
import { SectionedSidebar, type SectionedSection } from "@/features/showroom-shell/sectioned-sidebar";
import { ICONS, groupsFor, itemFor } from "@/components/layout/personal-nav";

const TITLES: Record<PersonalNavSection, { ar: string; en: string }> = {
  account: { ar: "حسابي", en: "My account" },
  work: { ar: "عملي", en: "My work" },
  business: { ar: "الأعمال", en: "Business" },
};

/**
 * A personal professional's navigation (installer, salesperson...) in the one sidebar every account shares.
 * `personalNavKeys` still decides what exists; this only draws it: Home on top, each group a section.
 */
export function PersonalKeysSidebar({ initialMode, keys }: { initialMode: SidebarMode; keys: readonly PersonalNavKey[] }) {
  const { t, locale } = useI18n();
  const ar = locale === "ar";
  const home = keys.includes("home") ? itemFor("home") : null;
  const sections: SectionedSection[] = groupsFor(keys)
    .map((g) => ({ ...g, keys: g.keys.filter((k) => k !== "home" && k !== "profile") }))
    .filter((g) => g.keys.length > 0)
    .map((g) => ({
      id: g.section,
      Icon: ICONS[g.keys[0]!] as SectionedSection["Icon"],
      title: ar ? TITLES[g.section].ar : TITLES[g.section].en,
      items: g.keys.map((k) => {
        const item = itemFor(k);
        return { href: item.href, label: t(item.key), exact: item.exact };
      }),
    }));
  // Only for a caller who has a navigation at all.
  if (keys.length > 0) sections.push(accountSection(ar));
  return (
    <SectionedSidebar
      initialMode={initialMode}
      groups={[]}
      sections={sections}
      home={home ? { href: home.href, label: t(home.key) } : undefined}
      ariaShortcuts={ar ? "اختصارات" : "Shortcuts"}
    />
  );
}
