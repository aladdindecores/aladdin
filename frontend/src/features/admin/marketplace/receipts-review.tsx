"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Button, Input, LabeledField } from "@/components/ui/controls";
import { Badge, Card, InlineError, SectionTitle, StatePanel } from "@/components/ui/primitives";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/ui/cn";
import { formatCount, formatDateTime, formatMoney } from "@/lib/ui/format";
import { refundOrderAction, reviewReceiptAction, type ReceiptResult } from "@/server/actions/marketplace-receipts";
import { RECEIPT_TABS, REFERENCE_LIMITS, referenceIsValid, type ReceiptItem, type ReceiptList, type ReceiptTab } from "./receipts-model";

const M = "marketplaceReceipts";
const PAGE = "/admin/marketplace/receipts";
type Done = "received" | "notReceived" | "refunded" | "notFound";
type Question = { text: string; done: Done; run: () => Promise<ReceiptResult> };

/** Transfers to Aladdin's InstaPay account: confirm them, wait for a new receipt, or send the money of cancelled orders back. */
export function ReceiptsReview({ list, tab, images, page = 1, pageSize = 20 }: { list: ReceiptList; tab: ReceiptTab; images: Record<string, string>; page?: number; pageSize?: number }) {
  const { t, locale } = useI18n();
  const [done, setDone] = useState<string | null>(null);
  const pageHref = (n: number) => `${PAGE}?tab=${tab}&page=${n}`;
  const linkClass = "text-label text-accent underline-offset-2 hover:underline";
  return (
    <div className="flex flex-col gap-md" data-testid="receipts-review">
      <nav className="flex flex-wrap gap-sm" aria-label={t(`${M}.title`)}>
        {RECEIPT_TABS.filter((key) => list.counts[key] !== null).map((key) => (
          <Link
            key={key}
            href={`${PAGE}?tab=${key}`}
            aria-current={key === tab ? "page" : undefined}
            className={cn("rounded-pill border px-3 py-1 text-label", key === tab ? "bg-primary text-primary-foreground" : "bg-surface text-fg-secondary")}
          >
            {t(`${M}.tabs.${key}`)} ({formatCount(list.counts[key] ?? 0, locale)})
          </Link>
        ))}
      </nav>
      <p role="status" className={done ? "text-body font-medium text-success" : "sr-only"}>{done}</p>
      {list.items.length === 0 ? (
        <StatePanel tone="neutral" title={t(`${M}.empty.${tab}`)} />
      ) : (
        <>
          <p className="text-body text-fg-secondary">{t(`${M}.hints.${tab}`)}</p>
          <ul className="flex flex-col gap-md">
            {list.items.map((item) => (
              <li key={item.order_id}>
                <ReceiptCard item={item} tab={tab} image={item.receipt ? images[item.receipt.object_key] : undefined} onDone={(key) => setDone(`${item.order_number}: ${t(`${M}.done.${key}`)}`)} />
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

function ReceiptCard({ item, tab, image, onDone }: { item: ReceiptItem; tab: ReceiptTab; image?: string; onDone: (done: Done) => void }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const id = useId();
  const [pending, start] = useTransition();
  const [question, setQuestion] = useState<Question | null>(null);
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const amount = formatMoney(item.amount_egp, locale);

  const ask = (next: Question) => { setError(null); setQuestion(next); };
  function run({ run: action, done }: Pick<Question, "run" | "done">) {
    setError(null);
    start(async () => {
      const result = await action().catch((): ReceiptResult => ({ ok: false, code: "unexpected" }));
      setQuestion(null);
      if (!result.ok) { setError(result.code); return; }
      onDone(done);
      router.refresh();
    });
  }

  const facts: [string, string | null][] = [
    ["amount", amount],
    ["kind", t(`${M}.kinds.${item.payment_method}`)],
    ["total", formatMoney(item.total_egp, locale)],
    ["buyer", item.buyer_name],
    ["seller", item.seller_name],
    ["sentTo", item.instapay_address],
    tab === "refunds" ? ["cancelledAt", item.cancelled_at && formatDateTime(item.cancelled_at, locale)] : ["receiptAt", item.receipt && formatDateTime(item.receipt.at, locale)],
    ["dueAt", tab === "waiting" && item.resubmit_due_at ? formatDateTime(item.resubmit_due_at, locale) : null],
  ];
  const proof = item.receipt;

  return (
    <Card className="grid gap-md tablet:grid-cols-[14rem_minmax(0,1fr)]" data-testid="receipt-card">
      {image ? (
        <a href={image} target="_blank" rel="noopener noreferrer" className="block self-start rounded-md focus-visible:outline-2" aria-label={`${t(`${M}.openReceipt`)} ${item.order_number}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a private, ticketed receipt URL; not an optimizable public image */}
          <img src={image} alt={t(`${M}.receiptAlt`, { order: item.order_number })} loading="lazy" className="max-h-72 w-full rounded-md border bg-surface-2 object-contain" />
        </a>
      ) : (
        <div className="flex h-32 items-center justify-center rounded-md bg-surface-2 p-sm text-center text-label text-fg-secondary">{t(`${M}.noImage`)}</div>
      )}
      <div className="flex min-w-0 flex-col gap-md">
        <div className="flex flex-wrap items-center gap-sm">
          <SectionTitle><bdi>{item.order_number}</bdi></SectionTitle>
          {tab === "refunds" && item.confirmed ? <Badge tone="info">{t(`${M}.wasConfirmed`)}</Badge> : null}
        </div>
        <dl className="grid grid-cols-1 gap-sm text-body tablet:grid-cols-2">
          {facts.map(([key, value]) => value ? (
            <div key={key} className="min-w-0">
              <dt className="text-label text-fg-secondary">{t(`${M}.fields.${key}`)}</dt>
              <dd className={cn("break-words text-fg", key === "amount" && "font-semibold")}><bdi>{value}</bdi></dd>
            </div>
          ) : null)}
        </dl>
        {tab === "refunds" && !item.confirmed ? <p className="text-label text-fg-secondary">{t(`${M}.neverConfirmed`)}</p> : null}

        {question ? (
          <div className="flex flex-col gap-sm rounded-md border bg-surface-2 p-md" role="group" aria-label={question.text}>
            <p className="text-body text-fg">{question.text}</p>
            <div className="flex flex-wrap gap-sm">
              <Button size="sm" autoFocus disabled={pending} onClick={() => run(question)}>{t(`${M}.yes`)}</Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => setQuestion(null)}>{t(`${M}.no`)}</Button>
            </div>
          </div>
        ) : tab === "refunds" ? (
          <form
            className="flex flex-col gap-sm"
            onSubmit={(e) => { e.preventDefault(); if (referenceIsValid(reference)) run({ done: "refunded", run: () => refundOrderAction(item.order_id, reference) }); }}
          >
            <LabeledField label={t(`${M}.reference`)} htmlFor={`${id}-ref`}>
              <Input id={`${id}-ref`} dir="ltr" autoComplete="off" maxLength={REFERENCE_LIMITS.max} value={reference} aria-describedby={`${id}-hint`} onChange={(e) => setReference(e.target.value)} />
            </LabeledField>
            <p id={`${id}-hint`} className="text-label text-fg-secondary">{t(`${M}.referenceHint`)}</p>
            <div className="flex flex-wrap gap-sm">
              <Button type="submit" size="sm" disabled={pending || !referenceIsValid(reference)}>{t(`${M}.refundSent`)}</Button>
              {item.confirmed ? null : (
                <Button size="sm" variant="outline" disabled={pending} onClick={() => ask({ text: t(`${M}.confirmNothing`), done: "notFound", run: () => refundOrderAction(item.order_id, null) })}>{t(`${M}.nothingArrived`)}</Button>
              )}
            </div>
          </form>
        ) : proof ? (
          <div className="flex flex-wrap gap-sm">
            <Button size="sm" disabled={pending} onClick={() => ask({ text: t(`${M}.confirmReceived`, { amount }), done: "received", run: () => reviewReceiptAction(item.order_id, proof.id, true) })}>{t(`${M}.received`)}</Button>
            {tab === "review" ? (
              <Button size="sm" variant="outline" disabled={pending} onClick={() => ask({ text: t(`${M}.confirmNotReceived`), done: "notReceived", run: () => reviewReceiptAction(item.order_id, proof.id, false) })}>{t(`${M}.notReceived`)}</Button>
            ) : null}
          </div>
        ) : null}
        {error ? <InlineError>{t(`${M}.errors.${error}`)}</InlineError> : null}
      </div>
    </Card>
  );
}
