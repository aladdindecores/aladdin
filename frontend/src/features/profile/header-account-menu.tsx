"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { ChevronDownIcon, ChevronRightIcon, GiftIcon, HeartIcon, HelpIcon, LogOutIcon, MapPinIcon, PackageIcon, RefreshIcon, UserIcon } from "@/components/ui/icons";
import { cn } from "@/lib/ui/cn";
import { signOut } from "@/server/actions/auth";

type Summary = { name: string; avatarUrl: string | null; addresses: boolean; base?: string; business?: boolean };
type Item = { href: string; ar: string; en: string; Icon: ComponentType<{ size?: number }>; needs?: "ordering" | "addresses" | "person" };

/** Only pages this product really has; a page that does not exist is left out, never linked. */
const ITEMS: readonly Item[] = [
  { href: "/market/orders", ar: "طلباتي", en: "Orders", Icon: PackageIcon, needs: "ordering" },
  { href: "/market/returns", ar: "المرتجعات", en: "Returns", Icon: RefreshIcon, needs: "ordering" },
  { href: "/addresses", ar: "العناوين", en: "Addresses", Icon: MapPinIcon, needs: "addresses" },
  { href: "/home/points", ar: "نقاطي ومكافآتي", en: "Points & rewards", Icon: GiftIcon, needs: "person" },
  { href: "/market/wishlist", ar: "المفضلة", en: "Wishlist", Icon: HeartIcon },
  { href: "/auth/support", ar: "محتاج مساعدة؟", en: "Need help?", Icon: HelpIcon },
];

/** The name the greeting uses: the first word, or two when the first is only the start of a compound Arabic name. */
export function shortName(full: string): string {
  const [first = "", second] = full.trim().split(/\s+/);
  return second && (first === "عبد" || first === "أبو") ? `${first} ${second}` : first;
}

const row = "flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-body font-semibold no-underline transition-colors hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";

/** The greeting block: a link to the profile, plain until the profile's address is known. */
function ProfileRow({ href, className, children }: { href: string | null; className: string; children: ReactNode }) {
  return href ? <Link href={href} className={className}>{children}</Link> : <div className={className}>{children}</div>;
}

/**
 * The header's account button for a signed-in caller, Noon style: "Hi, <name>" opening their pages and sign out.
 * The name and picture are fetched after the page shows; until then (or if that fails) the menu still works.
 */
export function HeaderAccountMenu({ locale, ordering, className }: { locale: "ar" | "en"; ordering: boolean; className?: string }) {
  const ar = locale === "ar";
  // undefined while it loads; null when it could not be had
  const [me, setMe] = useState<Summary | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    fetch("/api/account/summary", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<Summary>) : null))
      .then((summary) => { if (live) setMe(summary?.name ? summary : null); })
      .catch(() => { if (live) setMe(null); }); // the greeting is a nicety: the menu already works without it
    return () => { live = false; };
  }, []);

  // The caller's own pages: a business account's are under its type's URL. None is linked until we know which account this is
  // (a business account has no /home pages); if that cannot be had, a person's.
  const base = me === undefined ? null : (me?.base ?? "/home");
  const items = ITEMS.filter((item) => (item.needs === "ordering" ? ordering : item.needs === "addresses" ? me?.addresses : item.needs === "person" ? base === "/home" : true));
  const initials = (me?.name ?? "").trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  // A person is greeted by their first name; a business by its whole name.
  const greeted = me ? (me.business ? me.name : shortName(me.name)) : "";
  const close = (el: HTMLElement | null) => { if (el instanceof HTMLDetailsElement) el.open = false; };

  return (
    <details
      name="market-menu"
      className={cn("group relative", className)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) close(e.currentTarget); }}
      onKeyDown={(e) => { if (e.key === "Escape") { close(e.currentTarget); e.currentTarget.querySelector("summary")?.focus(); } }}
    >
      {/* Safari does not focus a clicked summary by itself; without focus the blur above never fires. */}
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-body font-bold [&::-webkit-details-marker]:hidden" onClick={(e) => e.currentTarget.focus()}>
        <UserIcon size={26} />
        <span className="max-w-40 truncate max-[900px]:sr-only">{me ? (ar ? `أهلاً، ${greeted}` : `Hi, ${greeted}`) : ar ? "حسابي" : "My account"}</span>
        <ChevronDownIcon size={16} className="transition-transform group-open:rotate-180 max-[900px]:hidden" />
      </summary>
      <div className="absolute end-0 top-full z-50 mt-2 w-72 rounded-xl border bg-surface p-2 text-fg shadow-lg max-[900px]:fixed max-[900px]:inset-x-3 max-[900px]:top-auto max-[900px]:w-auto" onClick={(e) => { if ((e.target as Element).closest("a")) close(e.currentTarget.parentElement); }}>
        <ProfileRow href={base ? `${base}/profile` : null} className="flex items-center gap-3 border-b p-2 pb-3 text-fg no-underline">
          <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-pill bg-surface-2 text-body font-bold">
            {me?.avatarUrl ? <Image src={me.avatarUrl} alt="" width={48} height={48} unoptimized className="size-full object-cover" /> : initials || <UserIcon size={22} />}
          </span>
          <span className="min-w-0">
            {me ? <span className="block truncate text-body-lg font-semibold">{me.name}</span> : null}
            <span className="flex items-center gap-1 text-label text-fg-secondary">{ar ? "ملفك الشخصي" : "Your profile"}<ChevronRightIcon size={14} className="rtl:rotate-180" /></span>
          </span>
        </ProfileRow>
        <ul className="m-0 flex list-none flex-col gap-0.5 py-2">
          {items.map(({ href: path, ar: labelAr, en, Icon, needs }) => {
            const href = needs === "addresses" ? `${base}${path}` : path;
            return <li key={href}><Link href={href} className={cn(row, "text-fg")}><Icon size={20} />{ar ? labelAr : en}</Link></li>;
          })}
        </ul>
        <form action={signOut} className="border-t pt-2">
          <button type="submit" className={cn(row, "cursor-pointer border-0 bg-transparent text-danger")}><LogOutIcon size={20} />{ar ? "تسجيل الخروج" : "Sign out"}</button>
        </form>
      </div>
    </details>
  );
}
