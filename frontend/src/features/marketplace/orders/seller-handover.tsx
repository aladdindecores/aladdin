"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/controls";
import { useI18n } from "@/lib/i18n/context";
import { formatDate } from "@/lib/ui/format";
import { CodeField } from "./code-field";
import { CODE_LENGTH, type SellerActionPayload, type SellerOrderActionName } from "./order-model";
import { money } from "./order-parts";
import type { OrderDocumentV2, OrderHandover } from "./order-types";

const M = "marketplaceCouriers.seller";
const note = "rounded-sm border bg-surface-2 p-sm text-body text-fg";

/** What the showroom of an order paid to Aladdin needs to know at this point: who takes it, and whether to ask for money. */
export function SellerHandoverNote({ order }: { order: OrderDocumentV2 }) {
  const { t, locale } = useI18n();
  const h = order.handover;
  if (!h) return null;
  const amount = money(h.collect_egp, locale);
  const name = h.courier_name ?? "";
  const lines: string[] = [];
  if (h.by === "aladdin") {
    lines.push(order.status === "delivery_failed" ? t(`${M}.comingBack`) : order.status === "shipped" ? t(`${M}.withCourier`, { name }) : h.trip ? t(`${M}.coming`, { name }) : t(`${M}.choosing`));
    if (order.status !== "delivery_failed") lines.push(t(`${M}.noCollect`));
  } else if (order.status === "delivery_failed") {
    lines.push(t(`${M}.bringBack`));
  } else {
    if (h.by === "seller") lines.push(t(`${M}.selfDelivery`));
    lines.push(h.collect_egp > 0 ? t(`${M}.collect`, { amount }) : t(`${M}.paid`));
    if (h.next_attempt_on) lines.push(t(`${M}.nextAttempt`, { date: formatDate(h.next_attempt_on, locale) }));
  }
  return <div role="status" className={`${note} grid gap-xs`}>{lines.map((text) => <p key={text}>{text}</p>)}</div>;
}

type Run = (action: SellerOrderActionName, payload?: SellerActionPayload) => Promise<void>;
type Parts = { handover: OrderHandover; busy: boolean; run: Run; open: string | null; setOpen: (panel: SellerOrderActionName | null) => void };

/** The buttons of an order the showroom hands over itself. They replace the shared ones: a code, a reason, no carrier form. */
export function sellerHandoverEntries(parts: Parts): Partial<Record<SellerOrderActionName, () => ReactNode>> {
  const pickup = parts.handover.by === "pickup";
  return {
    mark_shipped: () => <Ask {...parts} action="mark_shipped" label="goOut" question="goOutAsk" />,
    mark_delivered: () => <HandOver {...parts} />,
    mark_delivery_failed: () => (pickup ? <Ask {...parts} action="mark_delivery_failed" label="notPickedUp" question="notPickedUpAsk" danger /> : <NotDelivered {...parts} />),
    mark_returned_to_stock: () => <Ask {...parts} action="mark_returned_to_stock" label="backInStock" question="backInStockAsk" />,
  };
}

function Ask({ action, label, question, danger, busy, run, open, setOpen }: Parts & { action: SellerOrderActionName; label: string; question: string; danger?: boolean }) {
  const { t } = useI18n();
  if (open !== action) return <Button variant={danger ? "danger" : "primary"} onClick={() => setOpen(action)}>{t(`${M}.${label}`)}</Button>;
  return (
    <section className="grid gap-sm rounded-sm border p-md" aria-label={t(`${M}.${label}`)}>
      <p className="text-body">{t(`${M}.${question}`)}</p>
      <div className="flex flex-wrap gap-sm">
        <Button disabled={busy} onClick={() => run(action)}>{t("marketplaceCouriers.yes")}</Button>
        <Button variant="outline" disabled={busy} onClick={() => setOpen(null)}>{t("marketplaceCouriers.keep")}</Button>
      </div>
    </section>
  );
}

function HandOver({ handover, busy, run }: Parts) {
  const { t } = useI18n();
  const [code, setCode] = useState("");
  return (
    <form
      className="grid gap-sm rounded-sm border p-md"
      aria-label={t(`${M}.handOver`)}
      onSubmit={(e) => { e.preventDefault(); if (code.length === CODE_LENGTH) void run("mark_delivered", { code }); }}
    >
      <p className="text-body font-semibold text-fg">{t(`${M}.handOver`)}</p>
      <CodeField label={t(`${M}.code`)} hint={t(`${M}.${handover.by === "pickup" ? "handOverPickup" : "handOverDelivery"}`)} value={code} onChange={setCode} />
      <Button type="submit" disabled={busy || code.length !== CODE_LENGTH}>{t(`${M}.confirm`)}</Button>
    </form>
  );
}

/** The same two answers a courier gives. */
function NotDelivered({ handover, busy, run, open, setOpen }: Parts) {
  const { t } = useI18n();
  const T = "marketplaceCouriers.trips";
  const second = handover.attempts > 0;
  if (open !== "mark_delivery_failed") return <Button variant="outline" onClick={() => setOpen("mark_delivery_failed")}>{t(`${M}.notDelivered`)}</Button>;
  return (
    <section className="grid gap-sm rounded-sm border p-md" aria-label={t(`${T}.whatHappened`)}>
      <p className="text-body font-semibold text-fg">{t(`${T}.whatHappened`)}</p>
      {second ? <p className="text-label text-fg-secondary">{t(`${T}.lastAttempt`)}</p> : null}
      <Button variant="outline" disabled={busy} onClick={() => run("mark_delivery_failed", { reason: "no_answer" })}>{t(`${T}.${second ? "noAnswerLast" : "noAnswer"}`)}</Button>
      <Button variant="danger" disabled={busy} onClick={() => run("mark_delivery_failed", { reason: "refused" })}>{t(`${T}.refused`)}</Button>
      <Button variant="ghost" disabled={busy} onClick={() => setOpen(null)}>{t(`${T}.back`)}</Button>
    </section>
  );
}
