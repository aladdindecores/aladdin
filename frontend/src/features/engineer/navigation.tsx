"use client";

import {
  HomeIcon,
  ClipboardIcon,
  StorefrontIcon,
  BriefcaseIcon,
  UsersIcon,
  PackageIcon,
  HeartIcon,
  UserIcon,
  SettingsIcon,
} from "@/components/ui/icons";
import type { SidebarMode } from "@/lib/ui/sidebar-mode";
import { SectionedSidebar, type SectionedSection } from "@/features/showroom-shell/sectioned-sidebar";
import { useI18n } from "@/lib/i18n/context";
import { ShowroomSearch } from "@/features/showroom-shell/search";
import type { ShowroomNavGroup, ShowroomNavItem } from "@/features/showroom-shell/navigation";
import { ENGINEER_LINKS } from "./links";

const ICONS: Record<(typeof ENGINEER_LINKS)[number]["id"], ShowroomNavItem["Icon"]> = {
  home: HomeIcon,
  requests: ClipboardIcon,
  showrooms: StorefrontIcon,
  projects: BriefcaseIcon,
  professionals: UsersIcon,
  products: PackageIcon,
  teams: UsersIcon,
  saved: HeartIcon,
  profile: UserIcon,
};

const ENGINEER_GROUPS: readonly ShowroomNavGroup[] = [
  {
    label: { ar: "", en: "" },
    items: ENGINEER_LINKS.map((link) => ({
      id: link.id,
      label: { ar: link.ar, en: link.en },
      Icon: ICONS[link.id],
      href: link.href,
      capabilities: [],
      // Overview owns only /home; every other row owns its subtree (the longest path wins, so
      // "My projects" at /home/profile/portfolio is not swallowed by "My profile" at /home/profile).
      exact: link.id === "home",
    })),
  },
];

/** The header's search field: the Showroom's command palette, searching the Engineer's pages. */
export function EngineerSearch() {
  return <ShowroomSearch capabilities={[]} groups={ENGINEER_GROUPS} />;
}

/**
 * The Engineer's navigation: the same sectioned sidebar every account uses (icon rail, timeline sections,
 * display modes, hover reveal, mobile drawer, sign-out), filled with the Engineer's destinations.
 */
export function EngineerSidebar({ initialMode }: { initialMode: SidebarMode }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const t = (a: string, e: string) => (ar ? a : e);
  const item = (id: (typeof ENGINEER_LINKS)[number]["id"]) => {
    const l = ENGINEER_LINKS.find((x) => x.id === id)!;
    return { href: l.href, label: ar ? l.ar : l.en, exact: id === "home" };
  };
  const sections: SectionedSection[] = [
    { id: "work", Icon: BriefcaseIcon, title: t("عملي", "My work"), items: [item("requests"), item("projects"), item("teams")] },
    { id: "discover", Icon: StorefrontIcon, title: t("استكشف", "Discover"), items: [item("showrooms"), item("professionals"), item("products")] },
    { id: "saved", Icon: HeartIcon, title: t("المفضلة", "Saved ideas"), items: [item("saved")] },
    { id: "profile", Icon: UserIcon, title: t("حسابي", "My account"), items: [item("profile")] },
    { id: "settings", Icon: SettingsIcon, title: t("الإعدادات", "Settings"), items: [{ href: "/home/settings", label: t("الإعدادات", "Settings") }] },
  ];
  return (
    <SectionedSidebar
      initialMode={initialMode}
      sections={sections}
      home={{ href: item("home").href, label: item("home").label }}
      groups={ENGINEER_GROUPS}
      pointsHref="/home/points"
      ariaShortcuts={t("اختصارات", "Shortcuts")}
    />
  );
}
