"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/ui/cn";
import { formatDate, formatMoney, formatPercent } from "@/lib/ui/format";
import { ACCOUNT_PAGE_SIZE, breakdown, type AccountOrder, type Settlement } from "./account-model";

const M = "marketplaceAccounts";

export function Sum({ label, amount, tone }: { label: string; amount: number; tone?: "danger" | "success" }) {
  const { locale } = useI18n();
  return (
    <div className="min-w-0 rounded-md border bg-surface p-md shadow-card">
      <dt className="text-label text-fg-secondary">{label}</dt>
      <dd className={cn("mt-1 break-words text-title font-semibold tabular-nums", amount === 0 ? "text-fg-muted" : tone === "danger" ? "text-danger" : tone === "success" ? "text-success" : "text-fg")}>
        <bdi>{formatMoney(amount, locale)}</bdi>
      </dd>
    </div>
  );
}

function Line({ label, children, strong }: { label: ReactNode; children: ReactNode; strong?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-md py-2", strong && "border-t font-semibold text-fg")}>
      <dt className={strong ? undefined : "text-fg-secondary"}>{label}</dt>
      <dd className="shrink-0 tabular-nums text-fg"><bdi>{children}</bdi></dd>
    </div>
  );
}

/** One order: its amount, when it is paid, and the lines that lead to it. `side` picks the wording of the reader. */
export function OrderAccount({ order, side, open }: { order: AccountOrder; side: "admin" | "seller"; open?: boolean }) {
  const { t, locale } = useI18n();
  const owes = order.amount_egp < 0;
  return (
    <details open={open} className="group rounded-md border bg-surface" data-testid="account-order">
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-baseline justify-between gap-x-md gap-y-1 px-md py-sm focus-visible:outline-2">
        <span className="min-w-0">
          <bdi className="text-body font-medium text-fg">{order.order_number}</bdi>
          <span className="block text-label text-fg-secondary">{t(`${M}.${side}.states.${order.state}`, { date: formatDate(order.pay_on, locale) })}</span>
        </span>
        <span className={cn("text-body font-semibold tabular-nums", owes ? "text-danger" : "text-fg")}><bdi>{formatMoney(order.amount_egp, locale)}</bdi></span>
      </summary>
      <dl className="border-t px-md py-sm text-body">
        {order.delivered_at ? <Line label={t(`${M}.fields.deliveredAt`)}>{formatDate(order.delivered_at, locale)}</Line> : null}
        {breakdown(order).map((row) => (
          <Line key={row.key} label={t(`${M}.fields.${row.key === "freeToBuyer" ? "delivery" : row.key}`, { percent: formatPercent(order.share?.commission_percent, locale) })}>
            {row.amount === null ? t(`${M}.fields.freeToBuyer`) : formatMoney(row.amount, locale)}
          </Line>
        ))}
        <Line strong label={t(`${M}.${side}.total.${owes ? "debit" : "credit"}`)}>{formatMoney(Math.abs(order.amount_egp), locale)}</Line>
      </dl>
    </details>
  );
}

/** A closed transfer and the orders it covered. */
export function SettlementRow({ item, side }: { item: Settlement; side: "admin" | "seller" }) {
  const { t, locale } = useI18n();
  const kind = item.state === "refused" ? "refused" : item.amount_egp === 0 ? "closed" : item.direction;
  return (
    <details className="rounded-md border bg-surface" data-testid="settlement">
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-baseline justify-between gap-x-md gap-y-1 px-md py-sm focus-visible:outline-2">
        <span className="min-w-0">
          <span className="block break-words text-body font-medium text-fg">{item.seller_name ?? t(`${M}.${side}.history.${kind}`)}</span>
          <span className="block text-label text-fg-secondary">
            {item.seller_name ? `${t(`${M}.${side}.history.${kind}`)} · ` : ""}{formatDate(item.closed_at, locale)}
          </span>
        </span>
        <span className={cn("text-body font-semibold tabular-nums", item.state === "refused" ? "text-fg-muted line-through" : "text-fg")}><bdi>{formatMoney(item.amount_egp, locale)}</bdi></span>
      </summary>
      <dl className="border-t px-md py-sm text-body">
        {item.reference ? <Line label={t(`${M}.fields.reference`)}><span className="break-all">{item.reference}</span></Line> : null}
        {item.orders.map((o) => <Line key={o.order_id} label={<bdi>{o.order_number}</bdi>}>{formatMoney(o.amount_egp, locale)}</Line>)}
      </dl>
    </details>
  );
}

export function PageLinks({ page, total, hrefFor }: { page: number; total: number; hrefFor: (page: number) => string }) {
  const { t } = useI18n();
  const more = page * ACCOUNT_PAGE_SIZE < total;
  if (page <= 1 && !more) return null;
  const link = "py-2 text-label text-accent underline-offset-2 hover:underline";
  return (
    <nav className="flex justify-between gap-sm" aria-label={t(`${M}.pages.label`)}>
      {page > 1 ? <Link className={link} href={hrefFor(page - 1)}>{t(`${M}.pages.previous`)}</Link> : <span />}
      {more ? <Link className={link} href={hrefFor(page + 1)}>{t(`${M}.pages.next`)}</Link> : <span />}
    </nav>
  );
}
