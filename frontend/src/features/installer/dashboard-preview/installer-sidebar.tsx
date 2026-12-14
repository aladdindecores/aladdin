"use client";

import { useI18n } from "@/lib/i18n/context";
import type { SidebarMode } from "@/lib/ui/sidebar-mode";
import { SectionedSidebar, type SectionedSection } from "@/features/showroom-shell/sectioned-sidebar";
import { BriefcaseIcon, GiftIcon, SettingsIcon, StorefrontIcon, UserIcon } from "@/components/ui/icons";
import { INSTALLER_PRIMARY_NAV, INSTALLER_QUICK_NAV, type InstallerNavItem } from "./installer-nav";

const ALL = [...INSTALLER_PRIMARY_NAV, ...INSTALLER_QUICK_NAV];

/**
 * The craftsman's navigation, drawn by the one sidebar every account shares. Only destinations that exist
 * (the ones with a route) are listed; the preview pages pick the highlighted row by id.
 */
export function InstallerSidebar({
  initialMode,
  mobileOpen,
  onCloseMobile,
  previewActiveItemId,
}: {
  initialMode: SidebarMode;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  /** Kept for the preview pages' call sites; the sidebar is the production one everywhere. */
  production?: boolean;
  previewActiveItemId?: string;
}) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const byId = (id: string) => ALL.find((item) => item.id === id) as InstallerNavItem & { href: string };
  const entry = (id: string) => {
    const item = byId(id);
    return { href: item.href, label: ar ? item.label.ar : item.label.en, exact: item.href === "/home" };
  };
  const t = (a: string, e: string) => (ar ? a : e);
  const sections: SectionedSection[] = [
    { id: "work", Icon: BriefcaseIcon, title: t("شغلي", "My work"), items: [entry("jobs"), entry("my-work")] },
    { id: "network", Icon: StorefrontIcon, title: t("شبكتي", "My network"), items: [entry("my-showrooms"), entry("offers")] },
    { id: "growth", Icon: GiftIcon, title: t("النقاط والتقييمات", "Points & reviews"), items: [entry("rewards"), entry("reviews")] },
    { id: "account", Icon: UserIcon, title: t("حسابي", "My account"), items: [entry("account")] },
    { id: "settings", Icon: SettingsIcon, title: t("الإعدادات", "Settings"), items: [entry("settings")] },
  ];
  const home = entry("home");
  // A preview page names its row by id; the real pages are found from the path.
  const listed = new Set(sections.flatMap((s) => s.items.map((i) => i.href)));
  const previewHref = ALL.find((item) => item.id === previewActiveItemId)?.href;
  const named = previewHref && listed.has(previewHref) ? previewHref : null;

  return (
    <SectionedSidebar
      initialMode={initialMode}
      mobileOpen={mobileOpen}
      onCloseMobile={onCloseMobile}
      groups={[]}
      sections={sections}
      home={{ href: home.href, label: home.label }}
      pointsHref="/home/points"
      locate={named ? () => named : undefined}
      ariaShortcuts={t("اختصارات", "Shortcuts")}
    />
  );
}
