"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/controls";
import { MapPinIcon, PhoneIcon, TruckIcon } from "@/components/ui/icons";
import { Badge, Card, InlineError, SectionTitle, StatePanel } from "@/components/ui/primitives";
import { CodeField } from "@/features/marketplace/orders/code-field";
import { CODE_LENGTH, itemName } from "@/features/marketplace/orders/order-model";
import { useI18n } from "@/lib/i18n/context";
import { formatCount, formatDate, formatMoney } from "@/lib/ui/format";
import { courierCashHandedAction, courierStepAction, type CourierResult } from "@/server/actions/marketplace-couriers";
import { buyerAddress, isPromisedLater, mapHref, showroomAddress, tripTask, type CourierBoard, type CourierStep, type CourierTrip } from "./courier-model";

const M = "marketplaceCouriers";
const T = `${M}.trips`;

/** The courier's own page: one card per trip with the next thing to do, then the cash to hand over. Made for a phone in one hand. */
export function CourierTrips({ board }: { board: CourierBoard }) {
  const { t, locale } = useI18n();
  const [done, setDone] = useState<string | null>(null);
  const { act, pending, error } = useStep(setDone);
  const said = board.handed ? formatMoney(board.handed.amount_egp, locale) : "";
  const cash = formatMoney(board.cash_egp, locale);

  return (
    <div className="flex flex-col gap-md" data-testid="courier-trips">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <h1 className="text-title text-fg">{t(`${T}.title`)}</h1>
        <p className="text-body text-fg-secondary">{t(`${T}.cashOnYou`)}: <strong className="text-fg">{cash}</strong></p>
      </div>
      <p role="status" className={done ? "text-body font-medium text-success" : "sr-only"}>{done}</p>
      {board.trips.length === 0 ? (
        <StatePanel title={t(`${T}.empty.title`)} body={t(`${T}.empty.body`)} icon={<TruckIcon size={22} />} />
      ) : (
        <ul className="flex flex-col gap-md">
          {board.trips.map((trip) => (
            <li key={trip.id}><TripCard key={trip.state} trip={trip} today={board.today} onDone={setDone} /></li>
          ))}
        </ul>
      )}
      {board.handed ? (
        <Card pad="sm" className="flex flex-col gap-1">
          <SectionTitle>{t(`${T}.cashWaitTitle`)}</SectionTitle>
          <p className="text-body text-fg-secondary">{t(`${T}.cashWaitBody`, { amount: said })}</p>
        </Card>
      ) : board.cash_egp > 0 ? (
        <Card pad="sm" className="flex flex-col gap-sm">
          <SectionTitle>{t(`${T}.cashTitle`)}</SectionTitle>
          <p className="text-body text-fg-secondary">{t(`${T}.cashBody`)}</p>
          <Button disabled={pending} onClick={() => act(courierCashHandedAction, t(`${T}.done.cash`))}>{t(`${T}.cashHand`, { amount: cash })}</Button>
          {error ? <InlineError>{t(`${M}.errors.${error}`)}</InlineError> : null}
        </Card>
      ) : null}
    </div>
  );
}

/** Runs one recorded step, then reads the page again. */
function useStep(onDone: (text: string | null) => void) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const act = (run: () => Promise<CourierResult>, doneText: string) => {
    setError(null);
    onDone(null);
    start(async () => {
      const result = await run().catch((): CourierResult => ({ ok: false, code: "unexpected" }));
      if (!result.ok) return setError(result.code);
      onDone(doneText);
      router.refresh();
    });
  };
  return { act, pending, error };
}

function TripCard({ trip, today, onDone }: { trip: CourierTrip; today: string; onDone: (text: string | null) => void }) {
  const { t, locale } = useI18n();
  const { act, pending, error } = useStep(onDone);
  const [code, setCode] = useState("");
  const [asking, setAsking] = useState(false);
  const step = (name: CourierStep, value?: string) => act(() => courierStepAction(trip.id, name, value), `${trip.order_number}: ${t(`${T}.done.${name}`)}`);

  const task = tripTask(trip);
  const isReturn = trip.kind === "return";
  const toBuyer = task === "deliver" || task === "collectReturn";
  const second = !isReturn && trip.attempts > 0;
  const later = isPromisedLater(trip, today);
  const items = (trip.items ?? []).map((i) => `${itemName(i, locale)} × ${formatCount(i.quantity, locale)}`).join(locale === "ar" ? "، " : ", ");
  const showroom = <Stop name={trip.showroom.name} address={showroomAddress(trip, locale)} phone={trip.showroom.phone} />;
  const buyer = <Stop name={trip.buyer.name} address={buyerAddress(trip, locale)} phone={trip.buyer.phone} latitude={trip.buyer.latitude} longitude={trip.buyer.longitude} />;
  const simple = (name: CourierStep, label: string) => <Button disabled={pending} onClick={() => step(name)}>{t(`${T}.${label}`)}</Button>;

  let body: ReactNode;
  if (task === "collectOrder") {
    body = (
      <>
        {simple("picked_up", "pickedUp")}
        <div className="border-t pt-sm">
          <p className="text-label text-fg-secondary">{t(`${T}.then`)}</p>
          <p className="break-words text-body text-fg">{line([trip.buyer.name, buyerAddress(trip, locale)], locale)}</p>
        </div>
      </>
    );
  } else if (task === "bringBack") {
    body = <><p className="text-body text-fg-secondary">{t(`${T}.refusedNote`)}</p>{simple("brought_back", "broughtBack")}</>;
  } else if (task === "returnBack") {
    body = simple("brought_back", "broughtBackReturn");
  } else if (task === "collectReturn") {
    body = <>{simple("picked_up", "pickedUpReturn")}{later ? null : <Button variant="outline" disabled={pending} onClick={() => step("no_answer")}>{t(`${T}.noAnswer`)}</Button>}</>;
  } else {
    body = (
      <>
        <div className={trip.collect_egp > 0 ? "rounded-sm border border-warning/40 bg-warning/10 p-md" : "rounded-sm border border-success/40 bg-success/10 p-md"}>
          <p className="text-body-lg font-semibold text-fg">{trip.collect_egp > 0 ? t(`${T}.collect`, { amount: formatMoney(trip.collect_egp, locale) }) : t(`${T}.paid`)}</p>
          <p className="text-label text-fg-secondary">{t(`${T}.${trip.collect_egp > 0 ? "collectWhen" : "paidWhen"}`)}</p>
        </div>
        {asking ? (
          <div role="group" aria-label={t(`${T}.whatHappened`)} className="flex flex-col gap-sm rounded-sm border bg-surface-2 p-md">
            <p className="text-body font-semibold text-fg">{t(`${T}.whatHappened`)}</p>
            {second ? <p className="text-label text-fg-secondary">{t(`${T}.lastAttempt`)}</p> : null}
            {later ? null : <Button variant="outline" disabled={pending} onClick={() => step("no_answer")}>{t(`${T}.${second ? "noAnswerLast" : "noAnswer"}`)}</Button>}
            <Button variant="danger" disabled={pending} onClick={() => step("refused")}>{t(`${T}.refused`)}</Button>
            <Button variant="ghost" disabled={pending} onClick={() => setAsking(false)}>{t(`${T}.back`)}</Button>
          </div>
        ) : (
          <form className="flex flex-col gap-sm" onSubmit={(e) => { e.preventDefault(); if (code.length === CODE_LENGTH) step("delivered", code); }}>
            <CodeField label={t(`${T}.code`)} hint={t(`${T}.codeHint`)} value={code} onChange={setCode} />
            <Button type="submit" disabled={pending || code.length !== CODE_LENGTH}>{t(`${T}.delivered`)}</Button>
            <Button variant="ghost" disabled={pending} onClick={() => setAsking(true)}>{t(`${T}.notDelivered`)}</Button>
          </form>
        )}
      </>
    );
  }

  return (
    <Card pad="sm" className="flex flex-col gap-md">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <h2 className="text-title text-fg">{t(`${T}.steps.${task}`)}</h2>
        <span className="flex items-center gap-sm">
          {isReturn ? <Badge tone="info">{t(`${M}.returnBadge`)}</Badge> : null}
          <bdi dir="ltr" className="text-label text-fg-secondary">{trip.order_number}</bdi>
        </span>
      </div>
      {trip.next_attempt_on ? <p className="text-body font-medium text-warning">{t(`${T}.nextAttempt`, { date: formatDate(trip.next_attempt_on, locale) })}</p> : null}
      {toBuyer ? buyer : showroom}
      {toBuyer && trip.buyer.note ? <p className="break-words text-body text-fg"><span className="text-fg-secondary">{t(`${T}.note`)}: </span>{trip.buyer.note}</p> : null}
      {items ? <p className="break-words text-label text-fg-secondary">{items}</p> : null}
      {body}
      {error ? <InlineError>{t(`${M}.errors.${error}`)}</InlineError> : null}
    </Card>
  );
}

const line = (parts: string[], locale: "ar" | "en") => parts.filter(Boolean).join(locale === "ar" ? "، " : ", ");

/** Where to go: the name, the address, and one press to call or open the map. */
function Stop({ name, address, phone, latitude, longitude }: { name: string; address: string; phone: string | null; latitude?: number | null; longitude?: number | null }) {
  const { t } = useI18n();
  const link = "inline-flex min-h-10 items-center gap-2 rounded-sm border border-strong px-md text-label font-medium text-fg hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus";
  return (
    <div className="flex flex-col gap-sm">
      <div>
        <p className="break-words text-body-lg font-semibold text-fg">{name}</p>
        {address ? <p className="break-words text-body text-fg-secondary">{address}</p> : null}
      </div>
      <div className="flex flex-wrap gap-sm">
        {phone ? <a className={link} href={`tel:${phone}`} aria-label={`${t(`${T}.call`)} ${name}`}><PhoneIcon size={16} aria-hidden="true" />{t(`${T}.call`)}</a> : null}
        {address || latitude != null ? (
          <a className={link} href={mapHref(address, latitude, longitude)} target="_blank" rel="noopener noreferrer" aria-label={`${t(`${T}.map`)} ${name}`}><MapPinIcon size={16} aria-hidden="true" />{t(`${T}.map`)}</a>
        ) : null}
      </div>
    </div>
  );
}
