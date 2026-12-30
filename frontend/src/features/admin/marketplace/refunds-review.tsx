"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Button, Input, LabeledField, Select } from "@/components/ui/controls";
import { Badge, Card, InlineError, SectionTitle, StatePanel } from "@/components/ui/primitives";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/ui/cn";
import { formatCount, formatDateTime, formatMoney } from "@/lib/ui/format";
import { refundOrderAction } from "@/server/actions/marketplace-receipts";
import { refundExceptionAction, sendRefundAction } from "@/server/actions/marketplace-refunds";
import { REFERENCE_LIMITS, referenceIsValid } from "./receipts-model";
import { REASON_LIMITS, REFUND_ERRORS, REFUND_TABS, refundStep, type Bearer, type RefundError, type RefundItem, type RefundList, type RefundTab } from "./refunds-model";

const M = "marketplaceRefunds";
const PAGE = "/admin/marketplace/refunds";
type Done = "sent" | "closed" | "notFound" | "exception";
type Draft = { full: boolean; bearer: Bearer };
type Run = (done: Done, action: () => Promise<{ ok: boolean; code?: string }>) => void;

/** Money that goes back to buyers: what is due, by when, the transfer number, and the exception for one order. */
export function RefundsReview({ list, tab, images, page = 1, pageSize = 20 }: { list: RefundList; tab: RefundTab; images: Record<string, string>; page?: number; pageSize?: number }) {
  const { t, locale } = useI18n();
  const [done, setDone] = useState<string | null>(null);
  const pageHref = (n: number) => `${PAGE}?tab=${tab}&page=${n}`;
  const linkClass = "text-label text-accent underline-offset-2 hover:underline";
  return (
    <div className="flex flex-col gap-md" data-testid="refunds-review">
      <nav className="flex flex-wrap gap-sm" aria-label={t(`${M}.title`)}>
        {REFUND_TABS.map((key) => (
          <Link
            key={key}
            href={`${PAGE}?tab=${key}`}
            aria-current={key === tab ? "page" : undefined}
            className={cn("rounded-pill border px-3 py-1 text-label", key === tab ? "bg-primary text-primary-foreground" : "bg-surface text-fg-secondary")}
          >
            {t(`${M}.tabs.${key}`)} ({formatCount(list.counts[key], locale)})
          </Link>
        ))}
      </nav>
      <p role="status" className={done ? "text-body font-medium text-success" : "sr-only"}>{done}</p>
      {list.items.length === 0 ? (
        <StatePanel tone="neutral" title={t(`${M}.empty.${tab}`)} body={tab === "due" ? t(`${M}.emptyHint`) : undefined} />
      ) : (
        <>
          {tab === "due" ? <p className="text-body text-fg-secondary">{t(`${M}.hint`)}</p> : null}
          <ul className="flex flex-col gap-md">
            {list.items.map((item) => (
              <li key={item.refund_id ?? item.order_id}>
                <RefundCard item={item} tab={tab} image={item.receipt_key ? images[item.receipt_key] : undefined} onDone={(key) => setDone(`${item.order_number}: ${t(`${M}.done.${key}`)}`)} />
              </li>
            ))}
          </ul>
        </>
      )}
      {page > 1 || page * pageSize < list.total ? (
        <nav className="flex justify-between gap-sm" aria-label={t(`${M}.pages.label`)}>
          {page > 1 ? <Link className={linkClass} href={pageHref(page - 1)}>{t(`${M}.pages.previous`)}</Link> : <span />}
          {page * pageSize < list.total ? <Link className={linkClass} href={pageHref(page + 1)}>{t(`${M}.pages.next`)}</Link> : <span />}
        </nav>
      ) : null}
    </div>
  );
}

function RefundCard({ item, tab, image, onDone }: { item: RefundItem; tab: RefundTab; image?: string; onDone: (done: Done) => void }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<RefundError | null>(null);
  const egp = (n: number) => formatMoney(Number(n), locale);
  const when = (iso: string | null) => (iso ? formatDateTime(iso, locale) : null);

  const run: Run = (done, action) => {
    setError(null);
    start(async () => {
      const r = await action().catch(() => ({ ok: false, code: "unexpected" }));
      if (!r.ok) return setError(REFUND_ERRORS.find((known) => known === r.code) ?? "unexpected");
      onDone(done);
      router.refresh();
    });
  };

  const cash = Number(item.seller_cash_egp);
  const facts: [string, React.ReactNode][] = [
    ["buyer", item.buyer_name],
    ["phone", item.buyer_phone ? <a key="p" href={`tel:${item.buyer_phone}`} dir="ltr" className="underline underline-offset-2">{item.buyer_phone}</a> : null],
    ["seller", item.seller_name],
    ["returnNumber", item.return_number ? <bdi key="r" dir="ltr">{item.return_number}</bdi> : null],
    ["reason", locale === "ar" ? item.reason_label_ar : item.reason_label_en],
    tab === "due" ? ["dueAt", when(item.due_at)] : ["doneAt", when(item.done_at)],
    ["reference", item.reference ? <bdi key="f" dir="ltr">{item.reference}</bdi> : null],
  ];
  const sums: [string, string][] = [
    ["paid", egp(item.paid_egp)],
    ...(Number(item.deducted_egp) > 0 ? ([["deducted", `− ${egp(item.deducted_egp)}`]] as [string, string][]) : []),
    ...(item.seller_sends && cash > 0 ? ([["sellerPart", `− ${egp(cash)}`]] as [string, string][]) : []),
  ];

  return (
    <Card className={cn("grid gap-md", image && "tablet:grid-cols-[10rem_minmax(0,1fr)]")} data-testid="refund-card">
      {image ? (
        <a href={image} target="_blank" rel="noopener noreferrer" className="block self-start rounded-md focus-visible:outline-2" aria-label={`${t(`${M}.openReceipt`)} ${item.order_number}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a private, ticketed receipt URL; not an optimizable public image */}
          <img src={image} alt={t(`${M}.receiptAlt`, { order: item.order_number })} loading="lazy" className="max-h-56 w-full rounded-md border bg-surface-2 object-contain" />
        </a>
      ) : null}
      <div className="flex min-w-0 flex-col gap-md">
        <div className="flex flex-wrap items-center gap-sm">
          <SectionTitle><bdi>{item.order_number}</bdi></SectionTitle>
          <Badge tone="info">{t(`${M}.reasons.${item.reason}`)}</Badge>
        </div>
        <dl className="grid grid-cols-1 gap-sm text-body tablet:grid-cols-2">
          {facts.map(([key, value]) => value ? (
            <div key={key} className="min-w-0">
              <dt className="text-label text-fg-secondary">{t(`${M}.fields.${key}`)}</dt>
              <dd className="break-words text-fg">{value}</dd>
            </div>
          ) : null)}
        </dl>
        <dl className="grid gap-xs rounded-md bg-surface-2 p-md text-body">
          {sums.map(([key, value]) => (
            <div key={key} className="flex justify-between gap-sm">
              <dt className="text-fg-secondary">{t(`${M}.sums.${key}`)}</dt>
              <dd className="whitespace-nowrap tabular-nums text-fg">{value}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-sm font-semibold text-fg">
            <dt>{t(`${M}.sums.${tab === "due" ? "send" : "sent"}`)}</dt>
            <dd className="whitespace-nowrap tabular-nums">{egp(item.send_egp)}</dd>
          </div>
        </dl>
        {cash > 0 && !item.seller_sends && tab === "due" ? <p className="text-label text-fg-secondary">{t(`${M}.sellerOwes`, { amount: egp(cash) })}</p> : null}
        {item.exception?.reason ? <p className="text-label text-fg-secondary">{t(`${M}.exception.made`, { reason: item.exception.reason })}</p> : null}
        {tab === "due" ? (
          // a saved exception starts the forms again from what the database now holds
          <RefundForms key={`${item.exception?.full}-${item.exception?.bearer}`} item={item} pending={pending} run={run} />
        ) : null}
        {error ? <InlineError>{t(`${M}.errors.${error}`)}</InlineError> : null}
      </div>
    </Card>
  );
}

function RefundForms({ item, pending, run }: { item: RefundItem; pending: boolean; run: Run }) {
  const { t } = useI18n();
  const x = item.exception?.open ? item.exception : null;
  const [draft, setDraft] = useState<Draft>({ full: x?.full ?? false, bearer: x?.bearer ?? x?.rule.bearer ?? "aladdin" });
  const borne = x ? Number(draft.full ? x.all.borne_egp : x.rule.borne_egp) : 0;
  const changed = x !== null && (draft.full !== x.full || (borne > 0 && draft.bearer !== (x.bearer ?? x.rule.bearer)));
  return (
    <>
      {item.refund_id && x ? <ExceptionForm id={item.refund_id} exception={x} draft={draft} setDraft={setDraft} borne={borne} changed={changed} pending={pending} run={run} /> : null}
      {/* the amount above is still the old one: a transfer recorded now would close the refund without the exception */}
      {changed ? <p className="text-label text-fg-secondary">{t(`${M}.exception.saveFirst`)}</p> : <SendForm item={item} pending={pending} run={run} />}
    </>
  );
}

function SendForm({ item, pending, run }: { item: RefundItem; pending: boolean; run: Run }) {
  const { t, locale } = useI18n();
  const id = useId();
  const [reference, setReference] = useState("");
  const [asking, setAsking] = useState(false);
  const refundId = item.refund_id;
  const step = refundStep(item);

  if (step === "wait") return <p className="text-body text-fg">{t(`${M}.waitSeller`, { amount: formatMoney(Number(item.seller_cash_egp), locale) })}</p>;
  if (step === "close" && refundId) {
    return (
      <div className="flex flex-col gap-sm">
        <p className="text-body text-fg">{t(`${M}.nothingLeft`)}</p>
        <Button size="sm" className="self-start" disabled={pending} onClick={() => run("closed", () => sendRefundAction(refundId, null))}>{t(`${M}.close`)}</Button>
      </div>
    );
  }
  if (asking) {
    return (
      <div className="flex flex-col gap-sm rounded-md border bg-surface-2 p-md" role="group" aria-label={t(`${M}.confirmNothing`)}>
        <p className="text-body text-fg">{t(`${M}.confirmNothing`)}</p>
        <div className="flex flex-wrap gap-sm">
          <Button size="sm" autoFocus disabled={pending} onClick={() => run("notFound", () => refundOrderAction(item.order_id, null))}>{t(`${M}.yes`)}</Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setAsking(false)}>{t(`${M}.no`)}</Button>
        </div>
      </div>
    );
  }
  // a cancelled order may never have been paid: its receipt was not reviewed
  const unsure = refundId === null && !item.confirmed;
  return (
    <form
      className="flex flex-col gap-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (referenceIsValid(reference)) run("sent", () => (refundId ? sendRefundAction(refundId, reference) : refundOrderAction(item.order_id, reference)));
      }}
    >
      {unsure ? <p className="text-label text-fg-secondary">{t(`${M}.neverConfirmed`)}</p> : null}
      <LabeledField label={t(`${M}.reference`)} htmlFor={`${id}-ref`}>
        <Input id={`${id}-ref`} dir="ltr" autoComplete="off" maxLength={REFERENCE_LIMITS.max} value={reference} aria-describedby={`${id}-hint`} onChange={(e) => setReference(e.target.value)} />
      </LabeledField>
      <p id={`${id}-hint`} className="text-label text-fg-secondary">{t(`${M}.referenceHint`)}</p>
      <div className="flex flex-wrap gap-sm">
        <Button type="submit" size="sm" disabled={pending || !referenceIsValid(reference)}>{t(`${M}.send`)}</Button>
        {unsure ? <Button size="sm" variant="outline" disabled={pending} onClick={() => setAsking(true)}>{t(`${M}.nothingArrived`)}</Button> : null}
      </div>
    </form>
  );
}

/** For this order only: give everything back, or let the other side carry the shipping. It can only add to the refund. */
function ExceptionForm({ id, exception: x, draft: { full, bearer }, setDraft, borne, changed, pending, run }: {
  id: string;
  exception: NonNullable<RefundItem["exception"]>;
  draft: Draft;
  setDraft: (draft: Draft) => void;
  borne: number;
  changed: boolean;
  pending: boolean;
  run: Run;
}) {
  const { t, locale } = useI18n();
  const field = useId();
  const [reason, setReason] = useState("");
  const egp = (n: number) => formatMoney(Number(n), locale);
  const deducted = Number(x.rule.deducted_egp);
  // nothing is taken off and nobody carries anything: there is nothing to decide
  if (deducted <= 0 && borne <= 0) return null;
  const valid = reason.trim().length >= REASON_LIMITS.min;
  const radio = "flex items-start gap-sm text-body text-fg";
  return (
    <form
      className="flex flex-col gap-sm rounded-md border p-md"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed && valid) run("exception", () => refundExceptionAction(id, full, bearer === x.rule.bearer ? null : bearer, reason));
      }}
    >
      {deducted > 0 ? (
        <fieldset className="flex flex-col gap-sm">
          <legend className="mb-sm text-label text-fg-secondary">{t(`${M}.exception.title`)}</legend>
          <label className={radio}>
            {/* what the buyer was promised is never lowered again */}
            <input type="radio" className="mt-1" name={`${field}-full`} checked={!full} disabled={x.full} onChange={() => setDraft({ full: false, bearer })} />
            <span>{t(`${M}.exception.rule`)}<span className="block text-label text-fg-secondary">{t(`${M}.exception.ruleHint`, { amount: egp(deducted) })}</span></span>
          </label>
          <label className={radio}>
            <input type="radio" className="mt-1" name={`${field}-full`} checked={full} onChange={() => setDraft({ full: true, bearer })} />
            <span>{t(`${M}.exception.full`)}<span className="block text-label text-fg-secondary">{t(`${M}.exception.fullHint`, { amount: egp(x.all.refund_egp) })}</span></span>
          </label>
        </fieldset>
      ) : null}
      {borne > 0 ? (
        <LabeledField label={t(`${M}.exception.bearer`, { amount: egp(borne) })} htmlFor={`${field}-bearer`}>
          <Select id={`${field}-bearer`} value={bearer} onChange={(e) => setDraft({ full, bearer: e.target.value as Bearer })}>
            <option value="seller">{t(`${M}.exception.bearers.seller`)}</option>
            <option value="aladdin">{t(`${M}.exception.bearers.aladdin`)}</option>
          </Select>
        </LabeledField>
      ) : null}
      {changed ? (
        <>
          <LabeledField label={t(`${M}.exception.reason`)} htmlFor={`${field}-reason`}>
            <Input id={`${field}-reason`} maxLength={REASON_LIMITS.max} value={reason} onChange={(e) => setReason(e.target.value)} />
          </LabeledField>
          <Button type="submit" size="sm" variant="outline" className="self-start" disabled={pending || !valid}>{t(`${M}.exception.save`)}</Button>
        </>
      ) : null}
    </form>
  );
}
