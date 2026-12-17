"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import type { ComponentType } from "react";
import { useI18n } from "@/lib/i18n/context";
import { ProgressMeter } from "@/components/ui/primitives";
import { GiftIcon, HeartIcon, LogOutIcon, MapPinIcon, PackageIcon, RefreshIcon, ShieldIcon, UserIcon } from "@/components/ui/icons";
import { cn } from "@/lib/ui/cn";
import { signOut } from "@/server/actions/auth";

type Item = { id: string; href: string; ar: string; en: string; Icon: ComponentType<{ size?: number }> };

/**
 * The account menu beside the profile, in Noon's order and grouping. Only pages this product really has are listed; a page
 * that does not exist (payment cards, warranty claims, gift cards, QR code, notifications page) is left out, never linked.
 */
const GROUPS: readonly { id: string; label?: { ar: string; en: string }; items: readonly Item[] }[] = [
  {
    id: "shop",
    items: [
      { id: "orders", href: "/market/orders", ar: "طلباتي", en: "Orders", Icon: PackageIcon },
      { id: "returns", href: "/market/returns", ar: "المرتجعات", en: "Returns", Icon: RefreshIcon },
      { id: "points", href: "/home/points", ar: "نقاطي ومكافآتي", en: "Points & rewards", Icon: GiftIcon },
      { id: "wishlist", href: "/market/wishlist", ar: "المفضلة", en: "Wishlist", Icon: HeartIcon },
    ],
  },
  {
    id: "account",
    label: { ar: "حسابي", en: "My account" },
    items: [
      { id: "profile", href: "/home/profile", ar: "الملف الشخصي", en: "Profile", Icon: UserIcon },
      { id: "addresses", href: "/home/addresses", ar: "العناوين", en: "Addresses", Icon: MapPinIcon },
    ],
  },
  {
    id: "others",
    label: { ar: "أخرى", en: "Others" },
    items: [{ id: "security", href: "/home/settings/password", ar: "إعدادات الأمان", en: "Security settings", Icon: ShieldIcon }],
  },
];

// Noon style: each card holds rounded rows; the active row is a soft filled pill, a hovered one a lighter tint
const row = "flex min-h-12 items-center gap-3 rounded-lg px-3 py-2 text-body font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";
const card = "rounded-xl border bg-surface p-2";

export function AccountMenu({ displayName, email, avatarUrl, percent }: { displayName: string; email: string | null; avatarUrl: string | null; percent: number | null }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const pathname = usePathname();
  // the item whose address the page is at (or below)
  const active = GROUPS.flatMap((g) => g.items).find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))?.id ?? null;
  const initials = displayName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return (
    <aside className="flex min-w-0 flex-col gap-md" aria-label={ar ? "قائمة الحساب" : "Account menu"} data-testid="account-menu">
      <div className="rounded-xl border bg-surface p-md">
        <div className="flex items-center gap-3">
          <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-pill bg-surface-2 text-title font-semibold text-fg-secondary">
            {avatarUrl ? <Image src={avatarUrl} alt="" width={56} height={56} unoptimized className="size-full object-cover" /> : initials || <UserIcon size={24} />}
          </span>
          <div className="min-w-0">
            <p className="truncate text-body-lg font-semibold text-fg">{ar ? `أهلاً ${displayName}!` : `Hi ${displayName}!`}</p>
            {email ? <p className="truncate text-label text-fg-secondary" dir="ltr">{email}</p> : null}
          </div>
        </div>
        {percent !== null ? (
          <div className="mt-md">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-label font-medium text-fg">
              <span>{ar ? "اكتمال الملف" : "Profile completion"}</span>
              <b dir="ltr" className="rounded-pill bg-accent-solid/20 px-2 py-0.5">{percent}%</b>
            </div>
            <ProgressMeter value={percent} tone="accent" size="sm" label={ar ? "اكتمال الملف" : "Profile completion"} />
          </div>
        ) : null}
      </div>

      {GROUPS.map((group) => (
        <div key={group.id} className="flex flex-col gap-1.5">
          {group.label ? <p className="px-3 text-label font-semibold uppercase tracking-wide text-fg-muted">{ar ? group.label.ar : group.label.en}</p> : null}
          <ul className={cn(card, "flex flex-col gap-1")}>
            {group.items.map(({ id, href, ar: labelAr, en, Icon }) => (
              <li key={id}>
                <Link
                  href={href}
                  prefetch
                  aria-current={id === active ? "page" : undefined}
                  data-testid={`account-menu-${id}`}
                  className={cn(row, id === active ? "bg-accent-solid/20 font-bold text-fg" : "text-fg hover:bg-surface-2")}
                >
                  <Icon size={18} />
                  {ar ? labelAr : en}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}

      <form action={signOut} className={card}>
        <button type="submit" className={cn(row, "w-full text-fg hover:bg-surface-2")} data-testid="account-menu-signout">
          <LogOutIcon size={18} />
          {ar ? "تسجيل الخروج" : "Sign out"}
        </button>
      </form>
    </aside>
  );
}
