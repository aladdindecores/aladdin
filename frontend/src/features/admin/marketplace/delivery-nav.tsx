import Link from "next/link";
import type { TranslateFn } from "@/lib/i18n/translate";
import { cn } from "@/lib/ui/cn";

const PAGES = [
  { id: "prices", href: "/admin/marketplace/delivery" },
  { id: "showrooms", href: "/admin/marketplace/delivery/showrooms" },
] as const;

/** Our prices and the showrooms' prices; the second says how many decisions wait. */
export function DeliveryNav({ current, waiting, t }: { current: (typeof PAGES)[number]["id"]; waiting: number; t: TranslateFn }) {
  return (
    <nav aria-label={t("marketplaceDelivery.title")} className="flex flex-wrap gap-x-md border-b">
      {PAGES.map(({ id, href }) => (
        <Link
          key={id}
          href={href}
          aria-current={id === current ? "page" : undefined}
          className={cn("-mb-px flex min-h-11 flex-wrap items-center gap-x-sm border-b-2 px-sm py-sm text-body font-medium", id === current ? "border-accent text-fg" : "border-transparent text-fg-secondary hover:text-fg")}
        >
          {t(`marketplaceDelivery.pages.${id}`)}
          {id === "showrooms" && waiting > 0 ? <span className="rounded-pill bg-warning/15 px-2 py-0.5 text-label text-warning">{t("marketplaceDelivery.pages.waiting", { count: waiting })}</span> : null}
        </Link>
      ))}
    </nav>
  );
}
