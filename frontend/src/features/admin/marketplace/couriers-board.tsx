"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Button, ButtonLink, Checkbox, Input, LabeledField, Select } from "@/components/ui/controls";
import { Badge, Card, InlineError, SectionTitle, StatePanel } from "@/components/ui/primitives";
import { buyerAddress, showroomAddress, type Trip } from "@/features/marketplace/courier/courier-model";
import { itemName } from "@/features/marketplace/orders/order-model";
import { useI18n } from "@/lib/i18n/context";
import { toE164 } from "@/lib/contact/phone";
import { cn } from "@/lib/ui/cn";
import { formatCount, formatDate, formatDateTime, formatMoney } from "@/lib/ui/format";
import { assignTripAction, newOrderCodeAction, reviewCashAction, saveCourierAction, type CourierResult } from "@/server/actions/marketplace-couriers";
import { availableCouriers, cashRows, COURIER_TABS, firstTab, type BlockedCode, type CourierRow, type CouriersBoardData, type CourierTab, type OpenTrip, type WaitingTrip } from "./couriers-model";

const M = "marketplaceCouriers";
type Say = (text: string | null) => void;

/** Who delivers which order, and whose cash is still outside. */
export function CouriersBoard({ data, canInvite = false }: { data: CouriersBoardData; canInvite?: boolean }) {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<CourierTab>(() => firstTab(data));
  const [done, setDone] = useState<string | null>(null);
  const free = availableCouriers(data.couriers);
  const cash = cashRows(data.couriers);
  const count: Record<CourierTab, number> = { waiting: data.waiting.length, out: data.out.length, cash: cash.length, team: data.couriers.length };
  const invite = canInvite ? <ButtonLink href="/admin/staff" variant="outline" size="sm" className="self-start">{t(`${M}.invite`)}</ButtonLink> : null;

  return (
    <div className="flex flex-col gap-md" data-testid="couriers-board">
      {data.blocked.map((b) => <BlockedCard key={b.order_id} blocked={b} onDone={setDone} />)}
      <div className="flex flex-wrap gap-sm" role="group" aria-label={t(`${M}.title`)}>
        {COURIER_TABS.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={key === tab}
            onClick={() => { setTab(key); setDone(null); }}
            className={cn("rounded-pill border px-3 py-1 text-label focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus", key === tab ? "bg-primary text-primary-foreground" : "bg-surface text-fg-secondary")}
          >
            {t(`${M}.tabs.${key}`)} ({formatCount(count[key], locale)})
          </button>
        ))}
      </div>
      <p role="status" className={done ? "text-body font-medium text-success" : "sr-only"}>{done}</p>
      {tab === "waiting" && data.waiting.length > 0 && free.length === 0 ? <p className="text-body text-warning">{t(`${M}.noCourier`)}</p> : null}
      {tab === "team" || (tab === "waiting" && free.length === 0) ? invite : null}
      {count[tab] === 0 ? (
        <StatePanel title={t(`${M}.empty.${tab}.title`)} body={t(`${M}.empty.${tab}.body`)} />
      ) : (
        <ul className="grid grid-cols-1 gap-md desktop:grid-cols-2">
          {tab === "waiting" ? data.waiting.map((trip) => <li key={trip.return_id ?? trip.order_id}><TripCard trip={trip} couriers={free} onDone={setDone} /></li>) : null}
          {tab === "out" ? data.out.map((trip) => <li key={trip.id}><TripCard trip={trip} couriers={free} names={data.couriers} onDone={setDone} /></li>) : null}
          {tab === "cash" ? cash.map((c) => <li key={c.user_id}><CashCard key={c.handed?.id} courier={c} onDone={setDone} /></li>) : null}
          {tab === "team" ? data.couriers.map((c) => <li key={c.user_id}><CourierCard courier={c} onDone={setDone} /></li>) : null}
        </ul>
      )}
    </div>
  );
}

/** Sends one decision, then reads the page again. */
function useDecision(onDone: Say) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (action: () => Promise<CourierResult>, doneText: string, after?: () => void) => {
    setError(null);
    onDone(null);
    start(async () => {
      const result = await action().catch((): CourierResult => ({ ok: false, code: "unexpected" }));
      if (!result.ok) return setError(result.code);
      after?.();
      onDone(doneText);
      router.refresh();
    });
  };
  return { run, pending, error };
}

const ErrorText = ({ code }: { code: string | null }) => {
  const { t } = useI18n();
  return code ? <InlineError>{t(`${M}.errors.${code}`)}</InlineError> : null;
};

function BlockedCard({ blocked: b, onDone }: { blocked: BlockedCode; onDone: Say }) {
  const { t } = useI18n();
  const { run, pending, error } = useDecision(onDone);
  return (
    <section className="flex flex-col gap-sm rounded-md border border-warning/40 bg-warning/10 p-md" aria-label={`${t(`${M}.blockedTitle`)} ${b.order_number}`}>
      <p className="text-body font-semibold text-fg">{t(`${M}.blockedTitle`)}</p>
      <p className="text-body text-fg">{t(`${M}.blockedBody`, { order: b.order_number, buyer: b.buyer_name, seller: b.seller_name })}</p>
      <Button size="sm" className="self-start" disabled={pending} onClick={() => run(() => newOrderCodeAction(b.order_id), t(`${M}.done.newCode`, { order: b.order_number }))}>{t(`${M}.newCode`)}</Button>
      <ErrorText code={error} />
    </section>
  );
}

/** One order or return: from where, to whom, what is collected, and who takes it. */
function TripCard({ trip, couriers, names, onDone }: { trip: WaitingTrip | OpenTrip; couriers: CourierRow[]; names?: CourierRow[]; onDone: Say }) {
  const { t, locale } = useI18n();
  const id = useId();
  const { run, pending, error } = useDecision(onDone);
  const open = "state" in trip ? trip : null;
  const [choosing, setChoosing] = useState(!open);
  const options = couriers.filter((c) => c.user_id !== open?.courier_user_id);
  const [picked, setPicked] = useState("");
  // the only courier needs no choice
  const chosen = options.find((c) => c.user_id === (picked || (options.length === 1 ? options[0]!.user_id : "")));
  const isReturn = trip.kind === "return";
  const showroom: [string, string] = [trip.showroom.name, showroomAddress(trip, locale)];
  const buyer: [string, string] = [trip.buyer.name, buyerAddress(trip, locale)];
  const [from, to] = isReturn ? [buyer, showroom] : [showroom, buyer];
  const carrier = names?.find((c) => c.user_id === open?.courier_user_id)?.name;

  return (
    <Card pad="sm" className="flex h-full flex-col gap-md">
      <div className="flex flex-wrap items-center gap-sm">
        <SectionTitle><bdi>{trip.order_number}</bdi></SectionTitle>
        {isReturn ? <Badge tone="info">{t(`${M}.returnBadge`)}</Badge> : null}
        {open ? <Badge tone={open.state === "bringing_back" ? "warning" : "neutral"}>{t(`${M}.${isReturn ? "returnState" : "state"}.${open.state}`)}</Badge> : null}
      </div>
      <dl className="grid grid-cols-1 gap-sm text-body tablet:grid-cols-2">
        <Fact label={t(`${M}.from`)} value={from[0]} more={from[1]} />
        <Fact label={t(`${M}.to`)} value={to[0]} more={to[1]} />
        <Fact label={t(`${M}.products`)} value={products(trip, locale)} />
        {isReturn ? null : <Fact label={t(`${M}.collect`)} value={trip.collect_egp > 0 ? formatMoney(trip.collect_egp, locale) : t(`${M}.nothingToCollect`)} />}
        {open ? <Fact label={t(`${M}.courier`)} value={carrier ?? ""} /> : trip.since ? <Fact label={t(`${M}.since`)} value={formatDateTime(trip.since, locale)} /> : null}
      </dl>
      {trip.next_attempt_on ? <p className="text-label font-medium text-warning">{t(`${M}.nextAttempt`, { date: formatDate(trip.next_attempt_on, locale) })}</p> : null}
      {choosing && options.length > 0 ? (
        <form
          className="mt-auto flex flex-col gap-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (chosen) run(() => assignTripAction(trip.order_id, trip.return_id, chosen.user_id), t(`${M}.done.sent`, { order: trip.order_number, name: chosen.name ?? "" }), () => { if (open) setChoosing(false); });
          }}
        >
          <LabeledField label={t(`${M}.courier`)} htmlFor={id}>
            <Select id={id} value={chosen?.user_id ?? ""} onChange={(e) => setPicked(e.target.value)}>
              <option value="">{t(`${M}.chooseCourier`)}</option>
              {options.map((c) => <option key={c.user_id} value={c.user_id}>{t(`${M}.courierTrips`, { name: c.name ?? "", count: formatCount(c.open_trips, locale) })}</option>)}
            </Select>
          </LabeledField>
          <div className="flex flex-wrap gap-sm">
            <Button type="submit" size="sm" disabled={pending || !chosen}>{t(`${M}.send`)}</Button>
            {open ? <Button size="sm" variant="outline" disabled={pending} onClick={() => setChoosing(false)}>{t(`${M}.keep`)}</Button> : null}
          </div>
        </form>
      ) : open && options.length > 0 ? (
        <Button size="sm" variant="outline" className="mt-auto self-start" onClick={() => setChoosing(true)}>{t(`${M}.change`)}</Button>
      ) : null}
      <ErrorText code={error} />
    </Card>
  );
}

const products = (trip: Trip, locale: "ar" | "en") =>
  (trip.items ?? []).map((i) => `${itemName(i, locale)} × ${formatCount(i.quantity, locale)}`).join(locale === "ar" ? "، " : ", ");

function Fact({ label, value, more }: { label: string; value: string; more?: string }) {
  return value ? (
    <div className="min-w-0">
      <dt className="text-label text-fg-secondary">{label}</dt>
      <dd className="break-words text-fg"><bdi>{value}</bdi>{more ? <span className="block text-label text-fg-secondary">{more}</span> : null}</dd>
    </div>
  ) : null;
}

function CashCard({ courier: c, onDone }: { courier: CourierRow; onDone: Say }) {
  const { t, locale } = useI18n();
  const { run, pending, error } = useDecision(onDone);
  const [refusing, setRefusing] = useState(false);
  const name = c.name ?? "";
  const handed = c.handed;
  const amount = handed ? formatMoney(handed.amount_egp, locale) : "";
  const decide = (received: boolean) => handed && run(() => reviewCashAction(handed.id, received), t(`${M}.done.${received ? "cashReceived" : "cashRefused"}`, { amount, name }));
  return (
    <Card pad="sm" className="flex h-full flex-col gap-sm">
      <SectionTitle>{name}</SectionTitle>
      <dl><Fact label={t(`${M}.cashOn`)} value={formatMoney(c.cash_egp, locale)} /></dl>
      {!handed ? <p className="text-body text-fg-secondary">{t(`${M}.cashWaiting`)}</p> : (
        <>
          <p className="text-body text-fg">{t(`${M}.${refusing ? "cashRefusedAsk" : "cashSaid"}`, { amount })}</p>
          <div className="flex flex-wrap gap-sm">
            {refusing ? (
              <>
                <Button size="sm" variant="danger" autoFocus disabled={pending} onClick={() => decide(false)}>{t(`${M}.yes`)}</Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => setRefusing(false)}>{t(`${M}.keep`)}</Button>
              </>
            ) : (
              <>
                <Button size="sm" disabled={pending} onClick={() => decide(true)}>{t(`${M}.cashReceived`, { amount })}</Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => setRefusing(true)}>{t(`${M}.cashRefused`)}</Button>
              </>
            )}
          </div>
        </>
      )}
      <ErrorText code={error} />
    </Card>
  );
}

function CourierCard({ courier: c, onDone }: { courier: CourierRow; onDone: Say }) {
  const { t, locale } = useI18n();
  const id = useId();
  const { run, pending, error } = useDecision(onDone);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(c.name ?? "");
  const [phone, setPhone] = useState(c.phone ?? "");
  const [active, setActive] = useState(c.is_active);
  const phoneOk = !phone.trim() || toE164(phone) !== null;
  return (
    <Card pad="sm" className="flex h-full flex-col gap-sm">
      <div className="flex flex-wrap items-center gap-sm">
        <SectionTitle>{c.name ?? ""}</SectionTitle>
        {!c.has_role ? <Badge tone="danger">{t(`${M}.noRole`)}</Badge> : c.is_active ? null : <Badge tone="warning">{t(`${M}.paused`)}</Badge>}
      </div>
      {editing ? (
        <form
          className="flex flex-col gap-sm"
          onSubmit={(e) => { e.preventDefault(); if (phoneOk) run(() => saveCourierAction(c.user_id, name, phone, active), t(`${M}.done.saved`, { name: name.trim() }), () => setEditing(false)); }}
        >
          <LabeledField label={t(`${M}.name`)} htmlFor={`${id}-name`} hint={t(`${M}.nameHint`)}>
            <Input id={`${id}-name`} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </LabeledField>
          <LabeledField label={t(`${M}.phone`)} htmlFor={`${id}-phone`} error={phoneOk ? undefined : t(`${M}.phoneInvalid`)}>
            <Input id={`${id}-phone`} dir="ltr" type="tel" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </LabeledField>
          <Checkbox id={`${id}-active`} name="active" checked={active} onChange={setActive}>{t(`${M}.active`)}</Checkbox>
          <div className="flex flex-wrap gap-sm">
            <Button type="submit" size="sm" disabled={pending || !phoneOk || name.trim().length < 2}>{t(`${M}.save`)}</Button>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => setEditing(false)}>{t(`${M}.keep`)}</Button>
          </div>
        </form>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-sm text-body">
            <Fact label={t(`${M}.phone`)} value={c.phone ?? ""} />
            <Fact label={t(`${M}.openTrips`)} value={formatCount(c.open_trips, locale)} />
          </dl>
          <Button size="sm" variant="outline" className="mt-auto self-start" onClick={() => setEditing(true)}>{t(`${M}.edit`)}</Button>
        </>
      )}
      <ErrorText code={error} />
    </Card>
  );
}
