"use client";

import Image from "next/image";
import {
  BriefcaseIcon,
  GiftIcon,
  HeartIcon,
  HomeIcon,
  InboxIcon,
  LayersIcon,
  MailIcon,
  MoneyIcon,
  PackageIcon,
  PlusIcon,
  SettingsIcon,
  ShoppingBagIcon,
  SparklesIcon,
  StorefrontIcon,
  TagIcon,
  UserIcon,
  WrenchIcon,
  CameraIcon,
} from "@/components/ui/icons";
import { ButtonLink } from "@/components/ui/controls";
import { useI18n } from "@/lib/i18n/context";
import type { SidebarMode } from "@/lib/ui/sidebar-mode";
import { SectionedSidebar, type SectionedSection } from "@/features/showroom-shell/sectioned-sidebar";
import { ShowroomSearch } from "@/features/showroom-shell/search";
import type { ShowroomNavGroup, ShowroomNavItem } from "@/features/showroom-shell/navigation";
import { PERSONAL_LINKS, type PersonalLinkId } from "./links";

const ICONS: Record<PersonalLinkId, ShowroomNavItem["Icon"]> = {
  home: HomeIcon,
  ideas: CameraIcon,
  products: PackageIcon,
  technicians: WrenchIcon,
  engineers: BriefcaseIcon,
  showrooms: StorefrontIcon,
  projects: LayersIcon,
  favorites: HeartIcon,
  messages: MailIcon,
  offers: TagIcon,
  settings: SettingsIcon,
};

const GROUPS: readonly ShowroomNavGroup[] = [
  {
    label: { ar: "", en: "" },
    items: PERSONAL_LINKS.map((link) => ({
      id: link.id,
      label: { ar: link.ar, en: link.en },
      Icon: ICONS[link.id],
      href: link.href,
      capabilities: [],
      exact: link.id === "home",
    })),
  },
];

/** The header's search field, searching the Personal account's pages. */
export function PersonalSearch() {
  return <ShowroomSearch capabilities={[]} groups={GROUPS} />;
}

function PromoCard() {
  const { locale } = useI18n();
  const ar = locale === "ar";
  return (
    <div className="relative mb-2 overflow-hidden rounded-md border border-shell-line">
      <Image src="/assets/personal/project-promo.webp" alt="" width={360} height={270} loading="eager" className="h-28 w-full object-cover" />
      <div className="p-2.5">
        <p className="text-label font-semibold text-shell-fg">{ar ? "ابدأ مشروعك مع علاء الدين" : "Start your project with Aladdin"}</p>
        <ButtonLink href="/home/discover/projects" variant="accent" size="sm" className="mt-2 w-full">
          <PlusIcon size={14} />
          {ar ? "إنشاء مشروع جديد" : "New project"}
        </ButtonLink>
      </div>
    </div>
  );
}

/** The rail's order, collapsed and open alike, so the icon under the pointer stays put. */
const RAIL = ["discover", "home", "messages", "projects", "payments", "shopping", "pros", "account", "offers", "settings"] as const;

function link(id: PersonalLinkId) {
  return PERSONAL_LINKS.find((l) => l.id === id)!;
}

const pick = (id: PersonalLinkId, ar: boolean) => {
  const l = link(id);
  return { href: l.href, label: ar ? l.ar : l.en };
};

export function PersonalMarketSidebar({ initialMode }: { initialMode: SidebarMode }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const t = (a: string, e: string) => (ar ? a : e);
  const sections: SectionedSection[] = [
    { id: "discover", Icon: SparklesIcon, title: t("استكشف", "Discover"), items: [pick("ideas", ar), { href: "/home#suggestions", label: t("مقترحات لك", "For you"), exact: true }] },
    { id: "messages", Icon: InboxIcon, title: t("الرسائل", "Messages"), items: [pick("messages", ar)] },
    { id: "projects", Icon: LayersIcon, title: t("مشاريعي", "My projects"), items: [pick("projects", ar), pick("favorites", ar)] },
    { id: "shopping", Icon: ShoppingBagIcon, title: t("التسوق", "Shopping"), items: [pick("products", ar), pick("offers", ar)] },
    { id: "pros", Icon: WrenchIcon, title: t("المحترفون", "Professionals"), items: [pick("technicians", ar), pick("engineers", ar), pick("showrooms", ar)] },
    { id: "account", Icon: UserIcon, title: t("حسابي", "My account"), items: [{ href: "/home/profile", label: t("الملف الشخصي", "Profile") }, { href: "/home/addresses", label: t("العناوين", "Addresses") }] },
    // The gift icon is a second door to Offers, which the list already shows under Shopping.
    { id: "offers", Icon: GiftIcon, title: t("العروض", "Offers"), items: [pick("offers", ar)] },
    // Settings is its own door, never buried in a group (as in the showroom sidebar).
    { id: "settings", Icon: SettingsIcon, title: t("الإعدادات", "Settings"), items: [pick("settings", ar)] },
  ];
  return (
    <SectionedSidebar
      initialMode={initialMode}
      sections={sections}
      railOnly={["offers"]}
      home={{ href: "/home", label: t("الرئيسية", "Home") }}
      railOrder={RAIL}
      soon={[{ id: "payments", Icon: MoneyIcon, title: t("المدفوعات — قريبًا", "Payments — Soon") }]}
      groups={GROUPS}
      footerCard={<PromoCard />}
      ariaShortcuts={t("اختصارات", "Shortcuts")}
    />
  );
}
