"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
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
  ChevronDownIcon,
} from "@/components/ui/icons";
import { ButtonLink } from "@/components/ui/controls";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/ui/cn";
import type { SidebarMode } from "@/lib/ui/sidebar-mode";
import { ShowroomSidebar } from "@/features/showroom-shell/sidebar";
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
      <Image src="/assets/personal/project-promo.webp" alt="" width={360} height={270} className="h-28 w-full object-cover" />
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

/**
 * The sidebar's sections. The rail picks one: it moves to the top of the list (under Home) and opens,
 * the others stay below it, closed, in this order. A section with one destination is a plain link.
 */
type SectionId = "discover" | "messages" | "projects" | "shopping" | "pros" | "account" | "offers";

const SECTIONS: readonly {
  id: SectionId;
  Icon: ShowroomNavItem["Icon"];
  ar: string;
  en: string;
  items: readonly { href: string; ar: string; en: string }[];
}[] = [
  { id: "discover", Icon: SparklesIcon, ar: "استكشف", en: "Discover", items: [link("ideas"), { href: "/home#suggestions", ar: "مقترحات لك", en: "For you" }] },
  { id: "messages", Icon: InboxIcon, ar: "الرسائل", en: "Messages", items: [link("messages")] },
  { id: "projects", Icon: LayersIcon, ar: "مشاريعي", en: "My projects", items: [link("projects"), link("favorites")] },
  { id: "shopping", Icon: ShoppingBagIcon, ar: "التسوق", en: "Shopping", items: [link("products"), link("offers")] },
  { id: "pros", Icon: WrenchIcon, ar: "المحترفون", en: "Professionals", items: [link("technicians"), link("engineers"), link("showrooms")] },
  { id: "account", Icon: UserIcon, ar: "حسابي", en: "My account", items: [{ href: "/settings/profile", ar: "الملف الشخصي", en: "Profile" }, link("settings")] },
  { id: "offers", Icon: GiftIcon, ar: "العروض", en: "Offers", items: [link("offers")] },
];

/** The icon column's order, collapsed and open alike, so the icon under the pointer stays put. */
const RAIL = ["discover", "home", "messages", "projects", "payments", "shopping", "pros", "account", "offers"] as const;

function link(id: PersonalLinkId) {
  return PERSONAL_LINKS.find((l) => l.id === id)!;
}

export function PersonalMarketSidebar({ initialMode }: { initialMode: SidebarMode }) {
  const pathname = usePathname();
  const { locale } = useI18n();
  const ar = locale === "ar";
  // A pick belongs to the page it was made on; elsewhere the page's own section is the open one.
  const [pick, setPick] = useState<{ at: string; id: SectionId; open: boolean } | null>(null);
  const own = SECTIONS.find((s) => s.items.some((i) => i.href === pathname))?.id ?? null;
  const selected = pick && pick.at === pathname ? pick.id : own;
  const open = pick && pick.at === pathname ? pick.open : true;
  const choose = (id: SectionId) => setPick({ at: pathname, id, open: id === selected ? !open : true });
  const ordered = [...SECTIONS].sort((a, b) => Number(b.id === selected) - Number(a.id === selected))
    // The gift icon is a second door to Offers, which the list already shows under Shopping.
    .filter((s) => s.id !== "offers" || selected === "offers");

  const row = (active: boolean) =>
    cn(
      "flex min-h-10 w-full items-center gap-2 rounded-md border px-3 py-1.5 text-body font-semibold transition-colors",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
      active ? "border-[var(--warm-sand,currentColor)] bg-shell-active text-shell-active-fg" : "border-transparent text-shell-fg hover:bg-shell-2",
    );

  const select = (id: SectionId) => setPick({ at: pathname, id, open: true });
  const list = (narrow: boolean, peek: () => void) => narrow ? (
    <div onMouseEnter={peek}>
      <IconColumn selected={selected} onPick={(id) => { select(id); peek(); }} className="" />
    </div>
  ) : (
    <ul className="flex flex-col gap-0.5">
      <li>
        <Link href="/home" aria-current={pathname === "/home" ? "page" : undefined} className={row(pathname === "/home")}>
          <HomeIcon size={17} />
          {ar ? "الرئيسية" : "Home"}
        </Link>
      </li>
      {ordered.map(({ id, Icon, items, ...label }) => {
        const title = ar ? label.ar : label.en;
        if (items.length === 1) {
          const href = items[0]!.href;
          return (
            <li key={id}>
              <Link href={href} aria-current={pathname === href ? "page" : undefined} className={row(pathname === href)}>
                <Icon size={17} />
                {title}
              </Link>
            </li>
          );
        }
        const expanded = id === selected && open;
        return (
          <li key={id}>
            <button type="button" onClick={() => choose(id)} aria-expanded={expanded} className={cn(row(false), expanded && "text-shell-fg")}>
              <Icon size={17} />
              <span className="flex-1 text-start">{title}</span>
              <ChevronDownIcon size={15} className={cn("transition-transform", expanded && "rotate-180")} />
            </button>
            {expanded ? (
              <Timeline items={items} pathname={pathname} ar={ar} />
            ) : null}
          </li>
        );
      })}
    </ul>
  );

  return (
    <ShowroomSidebar
      initialMode={initialMode}
      groups={GROUPS}
      footerCard={<PromoCard />}
      renderNav={list}
      rail={
        <IconColumn
          selected={selected}
          onPick={select}
          className="max-h-full w-12 shrink-0 self-start overflow-y-auto rounded-pill border border-shell-line [scrollbar-width:none]"
        />
      }
    />
  );
}

/** A section's destinations on a timeline: one line through the centre of a ring per destination. */
function Timeline({ items, pathname, ar }: {
  items: readonly { href: string; ar: string; en: string }[];
  pathname: string;
  ar: boolean;
}) {
  return (
    <ul className="mb-1 ms-4">
      {items.map((item, index) => {
        const current = pathname === item.href;
        return (
          <li key={item.href} className="group relative">
            {/* 2px line at 4..6px and a 10px ring at 0..10px share the same centre; the line stops at the end rings. */}
            <span
              aria-hidden="true"
              className={cn(
                "absolute start-1 w-0.5 bg-[var(--muted-terracotta,currentColor)] opacity-50",
                index === 0 ? "top-1/2" : "top-0",
                index === items.length - 1 ? "bottom-1/2" : "bottom-0",
              )}
            />
            <span
              aria-hidden="true"
              className={cn(
                "absolute start-0 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-pill border-2 transition-colors",
                current
                  ? "border-[var(--warm-sand,currentColor)] bg-[var(--warm-sand,currentColor)] shadow-[0_0_0_3px_rgba(216,199,166,0.25)]"
                  : "border-[var(--muted-terracotta,currentColor)] bg-shell group-hover:bg-[var(--muted-terracotta,currentColor)]",
              )}
            />
            <Link
              href={item.href}
              aria-current={current ? "page" : undefined}
              className={cn(
                "block whitespace-nowrap rounded-sm py-2 pe-2 ps-6 text-label transition-colors",
                current ? "font-semibold text-[var(--warm-sand,currentColor)]" : "font-normal text-shell-fg-muted hover:text-shell-fg",
              )}
            >
              {ar ? item.ar : item.en}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The icon column: the whole collapsed sidebar, and the rail beside the list when open. Hovering (or
 * tapping) a section's icon opens that section; an entry without a page is shown as "Soon".
 */
function IconColumn({ selected, onPick, className }: {
  selected: SectionId | null;
  onPick: (id: SectionId) => void;
  className: string;
}) {
  const { locale } = useI18n();
  const pathname = usePathname();
  const ar = locale === "ar";
  const box = "grid h-9 w-9 shrink-0 place-items-center rounded-pill focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";
  const tone = (on: boolean) =>
    on ? "bg-[var(--warm-sand)] text-[var(--muted-terracotta)]" : "text-shell-fg-secondary hover:bg-shell-2 hover:text-shell-fg";

  return (
    <nav aria-label={ar ? "اختصارات" : "Shortcuts"} className={cn("flex flex-col items-center gap-2 py-2", className)}>
      {RAIL.map((id) => {
        if (id === "home") {
          const title = ar ? "الرئيسية" : "Home";
          return (
            <Link key={id} href="/home" aria-label={title} title={title} className={cn(box, tone(!selected && pathname === "/home"))}>
              <HomeIcon size={18} />
            </Link>
          );
        }
        if (id === "payments") {
          const title = ar ? "المدفوعات — قريبًا" : "Payments — Soon";
          return (
            <span key={id} title={title} aria-label={title} className={cn(box, "text-shell-fg-secondary opacity-40")}>
              <MoneyIcon size={18} />
            </span>
          );
        }
        const { Icon, ...label } = SECTIONS.find((s) => s.id === id)!;
        const title = ar ? label.ar : label.en;
        return (
          <button
            key={id}
            type="button"
            aria-label={title}
            aria-pressed={selected === id}
            onMouseEnter={() => onPick(id)}
            onClick={() => onPick(id)}
            className={cn(box, tone(selected === id))}
          >
            <Icon size={18} />
          </button>
        );
      })}
    </nav>
  );
}
