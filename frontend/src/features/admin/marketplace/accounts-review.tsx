"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { Button, Input, LabeledField } from "@/components/ui/controls";
import { Badge, Card, InlineError, SectionTitle, StatePanel } from "@/components/ui/primitives";
import { ACCOUNT_TABS, REFERENCE_MAX, referenceIsValid, type AccountError, type AccountList, type AccountTab, type ShowroomAccount } from "@/features/marketplace/accounts/account-model";
import { OrderAccount, PageLinks, SettlementRow } from "@/features/marketplace/accounts/account-parts";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/ui/cn";
import { formatCount, formatDate, formatDateTime, formatMoney } from "@/lib/ui/format";
import { payShowroomAction, reviewDebtReceiptAction, type AccountResult } from "@/server/actions/marketplace-accounts";

const M = "marketplaceAccounts";
const PAGE = "/admin/marketplace/accounts";
type Done = "paid" | "closed" | "received" | "notReceived";
type Run = (action: () => Promise<AccountResult>, done: Done) => void;

/** What Aladdin transfers to showrooms, what they owe, and what is settled. The database computed every amount. */
export function AccountsReview({ list, tab, images, page = 1 }: { list: AccountList; tab: AccountTab; images: Record<string, string>; page?: number }) {
  const { t, locale } = useI18n();
  const [done, setDone] = useState<string | null>(null);
  const empty = tab === "done" ? list.settlements.length === 0 : list.accounts.length === 0;
  return (
    <div className="flex flex-col gap-md" data-testid="accounts-review">
      <nav className="flex flex-wrap gap-sm" aria-label={t(`${M}.admin.title`)}>
        {ACCOUNT_TABS.map((key) => (
          <Link
            key={key}
            href={`${PAGE}?tab=${key}`}
            aria-current={key === tab ? "page" : undefined}
            className={cn("rounded-pill border px-3 py-1 text-label", key === tab ? "bg-primary text-primary-foreground" : "bg-surface text-fg-secondary")}
          >
            {t(`${M}.admin.tabs.${key}`)}{key === "done" ? "" : ` (${formatCount(list.counts[key], locale)})`}
          </Link>
        ))}
      </nav>
      <p role="status" className={done ? "text-body font-medium text-success" : "sr-only"}>{done}</p>
      {empty ? <StatePanel title={t(`${M}.admin.empty.${tab}.title`)} body={t(`${M}.admin.empty.${tab}.body`)} /> : null}
      <ul className="flex flex-col gap-md">
        {tab === "done"
          ? list.settlements.map((s) => <li key={s.id}><SettlementRow item={s} side="admin" /></li>)
          : list.accounts.map((a) => (
              <li key={a.organization_id}>
                <AccountCard account={a} tab={tab} image={a.pending?.receipt_key ? images[a.pending.receipt_key] : undefined} onDone={(key) => setDone(`${a.seller_name}: ${t(`${M}.admin.done.${key}`)}`)} />
              </li>
            ))}
      </ul>
      <PageLinks page={page} total={list.total} hrefFor={(n) => `${PAGE}?tab=${tab}&page=${n}`} />
    </div>
  );
}

function AccountCard({ account, tab, image, onDone }: { account: ShowroomAccount; tab: "pay" | "owed"; image?: string; onDone: (done: Done) => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<AccountError | null>(null);
  const run: Run = (action, done) => {
    setError(null);
    start(async () => {
      const result = await action().catch((): AccountResult => ({ ok: false, code: "unexpected" }));
      if (!result.ok) { setError(result.code); return; }
      onDone(done);
      router.refresh();
    });
  };
  return (
    <Card className="flex flex-col gap-md" data-testid="account-card">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <SectionTitle><bdi>{account.seller_name}</bdi></SectionTitle>
        {account.sums.breach && account.sums.debt_egp > 0 ? <Badge tone="danger">{t(`${M}.admin.breach.${account.sums.action}`)}</Badge> : null}
      </div>
      {tab === "pay" ? <Payout account={account} pending={pending} run={run} /> : <Debt account={account} image={image} pending={pending} run={run} />}
      {error ? <InlineError>{t(`${M}.errors.${error}`)}</InlineError> : null}
      {account.orders.length > 0 ? (
        <section className="flex flex-col gap-sm" aria-label={t(`${M}.orders`)}>
          <h3 className="text-label font-medium text-fg-secondary">{t(`${M}.orders`)}</h3>
          {account.orders.map((o) => <OrderAccount key={o.order_id} order={o} side="admin" />)}
        </section>
      ) : null}
    </Card>
  );
}

function Amount({ label, amount }: { label: string; amount: number }) {
  const { locale } = useI18n();
  return (
    <p className="text-body text-fg-secondary">
      {label}
      <strong className="block text-headline font-semibold tabular-nums text-fg"><bdi>{formatMoney(amount, locale)}</bdi></strong>
    </p>
  );
}

function Payout({ account, pending, run }: { account: ShowroomAccount; pending: boolean; run: Run }) {
  const { t, locale } = useI18n();
  const id = useId();
  const [reference, setReference] = useState("");
  // one key per transfer: pressing again after a lost answer is the same payout, not a second one
  const key = useRef<{ amount: number; value: string } | null>(null);
  const { sums, payout_account: to } = account;
  const due = sums.ready_egp > 0 && (sums.payout_egp > 0 || sums.debt_egp === 0);

  function pay(done: Done) {
    if (key.current?.amount !== sums.payout_egp) key.current = { amount: sums.payout_egp, value: crypto.randomUUID() };
    const value = key.current.value;
    run(async () => {
      const result = await payShowroomAction(account.organization_id, sums.payout_egp, reference, value);
      if (result.ok) { key.current = null; setReference(""); }
      return result;
    }, done);
  }

  return (
    <>
      {due ? <Amount label={t(`${M}.admin.payNow`)} amount={sums.payout_egp} /> : <p className="text-body text-fg">{t(`${M}.admin.nothingNow`)}</p>}
      {due && sums.deducted_egp > 0 ? <p className="text-label text-fg-secondary">{t(`${M}.admin.deducted`, { amount: formatMoney(sums.deducted_egp, locale) })}</p> : null}
      {sums.waiting_egp > 0 ? <p className="text-label text-fg-secondary">{t(`${M}.admin.nextOn`, { amount: formatMoney(sums.waiting_egp, locale), date: formatDate(sums.next_pay_on, locale) })}</p> : null}
      {sums.held_egp > 0 ? <p className="text-label text-fg-secondary">{t(`${M}.admin.heldNow`, { amount: formatMoney(sums.held_egp, locale) })}</p> : null}
      {!due ? null : sums.payout_egp === 0 ? (
        <div className="flex flex-col items-start gap-sm">
          <p className="text-body text-fg-secondary">{t(`${M}.admin.closeHint`)}</p>
          <Button size="sm" disabled={pending} onClick={() => pay("closed")}>{t(`${M}.admin.close`)}</Button>
        </div>
      ) : !to ? (
        <p className="rounded-md bg-warning/10 p-sm text-body text-warning">{t(`${M}.admin.noAccount`)}</p>
      ) : (
        <form className="flex flex-col gap-sm" onSubmit={(e) => { e.preventDefault(); if (referenceIsValid(reference)) pay("paid"); }}>
          <p className="rounded-md bg-surface-2 p-md text-body">
            <span className="block text-label text-fg-secondary">{t(`${M}.fields.account`)}</span>
            <span className="block break-all font-semibold text-fg"><bdi dir="ltr">{to.address}</bdi></span>
            <span className="block text-fg-secondary"><bdi>{to.name}</bdi></span>
          </p>
          <LabeledField label={t(`${M}.fields.reference`)} htmlFor={`${id}-ref`}>
            <Input id={`${id}-ref`} dir="ltr" autoComplete="off" maxLength={REFERENCE_MAX} value={reference} aria-describedby={`${id}-hint`} onChange={(e) => setReference(e.target.value)} />
          </LabeledField>
          <p id={`${id}-hint`} className="text-label text-fg-secondary">{t(`${M}.admin.referenceHint`)}</p>
          <div><Button type="submit" size="sm" disabled={pending || !referenceIsValid(reference)}>{t(`${M}.admin.paid`)}</Button></div>
        </form>
      )}
    </>
  );
}

function Debt({ account, image, pending, run }: { account: ShowroomAccount; image?: string; pending: boolean; run: Run }) {
  const { t, locale } = useI18n();
  const [asked, setAsked] = useState<boolean | null>(null);
  const { sums, pending: receipt } = account;
  const question = asked === null || !receipt ? null : t(`${M}.admin.${asked ? "confirmReceived" : "confirmNotReceived"}`, { amount: formatMoney(receipt.amount_egp, locale) });
  return (
    <>
      {sums.debt_egp > 0 ? (
        <div>
          <Amount label={t(`${M}.admin.owes`)} amount={sums.debt_egp} />
          <p className="mt-1 text-label text-fg-secondary">{t(`${M}.admin.${sums.auto_deduct ? "waitingDeduct" : "waiting"}`, { date: formatDate(sums.debt_due_on, locale) })}</p>
        </div>
      ) : null}
      {receipt ? (
        <div className="grid gap-md rounded-md border p-md tablet:grid-cols-[12rem_minmax(0,1fr)]">
          {image ? (
            <a href={image} target="_blank" rel="noopener noreferrer" className="block self-start rounded-md focus-visible:outline-2" aria-label={`${t(`${M}.openReceipt`)} ${account.seller_name ?? ""}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a private, ticketed receipt URL; not an optimizable public image */}
              <img src={image} alt={t(`${M}.receiptAlt`, { name: account.seller_name ?? "" })} loading="lazy" className="max-h-60 w-full rounded-md border bg-surface-2 object-contain" />
            </a>
          ) : (
            <div className="flex h-28 items-center justify-center rounded-md bg-surface-2 p-sm text-center text-label text-fg-secondary">{t(`${M}.noImage`)}</div>
          )}
          <div className="flex min-w-0 flex-col gap-sm">
            <p className="text-body text-fg">{t(`${M}.admin.receipt`, { amount: formatMoney(receipt.amount_egp, locale) })}</p>
            <p className="text-label text-fg-secondary">{t(`${M}.fields.receiptAt`)}: <bdi>{formatDateTime(receipt.created_at, locale)}</bdi></p>
            {question ? (
              <div className="flex flex-col gap-sm rounded-md border bg-surface-2 p-md" role="group" aria-label={question}>
                <p className="text-body text-fg">{question}</p>
                <div className="flex flex-wrap gap-sm">
                  <Button size="sm" autoFocus disabled={pending} onClick={() => { const received = asked === true; setAsked(null); run(() => reviewDebtReceiptAction(receipt.id, received), received ? "received" : "notReceived"); }}>{t(`${M}.yes`)}</Button>
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => setAsked(null)}>{t(`${M}.no`)}</Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-sm">
                <Button size="sm" disabled={pending} onClick={() => setAsked(true)}>{t(`${M}.admin.received`)}</Button>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => setAsked(false)}>{t(`${M}.admin.notReceived`)}</Button>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
