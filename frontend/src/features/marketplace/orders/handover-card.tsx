"use client";

import { useI18n } from "@/lib/i18n/context";
import { formatDate } from "@/lib/ui/format";
import { money } from "./order-parts";
import type { OrderDocumentV2, OrderHandover } from "./order-types";

const M = "marketplaceCouriers.order";

/** Which words describe the order now: [title, body, values of the body]. */
function news(status: OrderDocumentV2["status"], h: OrderHandover, seller: string, date: string): [string, string | null, Record<string, string>?] {
  if (status === "delivery_failed") return ["goingBack", "goingBackBody"];
  if (status === "shipped") {
    if (h.attempts > 0) return ["onTheWay", date ? "secondVisitOn" : "secondVisit", { date }];
    if (h.by === "seller") return ["onTheWay", "sellerCalls", { seller }];
    return ["onTheWay", h.courier_name ? "willCall" : null, { name: h.courier_name ?? "" }];
  }
  if (h.by === "pickup") return ["readyPickup", "readyPickupBody"];
  if (h.by === "seller") return ["ready", "sellerPrepares"];
  return h.trip ? ["toShowroom", "toShowroomBody"] : ["ready", "choosing"];
}

/** Where an order paid to Aladdin is now, and the code that proves the buyer has it. */
export function HandoverCard({ order }: { order: OrderDocumentV2 }) {
  const { t, locale } = useI18n();
  const h = order.handover;
  if (!h) return null;
  const [title, body, values] = news(order.status, h, order.seller.name, h.next_attempt_on ? formatDate(h.next_attempt_on, locale) : "");
  const giver = h.by === "pickup" ? "Pickup" : `${h.collect_egp > 0 ? "Pay" : ""}${h.by === "seller" ? "Seller" : "Aladdin"}`;
  return (
    <section className="grid gap-md rounded-md border bg-surface p-md shadow-card" aria-labelledby="bo-handover">
      <div role="status">
        <h2 id="bo-handover" className="text-title text-fg" data-plain>{t(`${M}.${title}`)}</h2>
        {body ? <p className="text-body text-fg-secondary">{t(`${M}.${body}`, values)}</p> : null}
      </div>
      {h.code ? (
        <div className="grid gap-1 border-t pt-md">
          <h3 className="text-label font-semibold text-fg-secondary">{t(`${M}.${h.by === "pickup" ? "codePickup" : "codeDelivery"}`)}</h3>
          <p className="text-display font-bold tracking-widest text-fg tabular-nums" data-testid="handover-code"><bdi dir="ltr">{h.code}</bdi></p>
          <p className="text-body text-fg">{t(`${M}.give${giver}`, { amount: money(h.collect_egp, locale) })} {t(`${M}.keepSecret`)}</p>
        </div>
      ) : h.code_blocked ? (
        <p className="border-t pt-md text-body text-fg">{t(`${M}.blocked`)}</p>
      ) : null}
    </section>
  );
}
