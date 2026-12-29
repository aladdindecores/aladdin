"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { Button, Input, LabeledField } from "@/components/ui/controls";
import { Card, InlineError, SectionTitle, StatePanel } from "@/components/ui/primitives";
import { useI18n } from "@/lib/i18n/context";
import { uploadWithGrant } from "@/lib/storage/browser-upload";
import { MARKETPLACE_IMAGE_ALLOWED_TYPES, MARKETPLACE_IMAGE_MAX_BYTES } from "@/lib/storage/marketplace-images";
import { formatDate, formatMoney } from "@/lib/ui/format";
import { confirmDebtReceiptAction, requestDebtReceiptUploadAction, savePayoutAccountAction } from "@/server/actions/marketplace-accounts";
import { addressIsValid, nameIsValid, type AccountError, type SellerAccount } from "./account-model";
import { OrderAccount, PageLinks, SettlementRow, Sum } from "./account-parts";

const M = "marketplaceAccounts";

/** What Aladdin owes the showroom, what it owes Aladdin, and why. The database computed every amount. */
export function ShowroomAccountView({ account, page = 1 }: { account: SellerAccount; page?: number }) {
  const { t } = useI18n();
  const { sums } = account;
  const empty = account.orders.length === 0 && account.history_total === 0;
  return (
    <div className="flex flex-col gap-lg" data-testid="showroom-account">
      <dl className="grid grid-cols-1 gap-md tablet:grid-cols-3">
        <Sum label={t(`${M}.seller.sums.credit`)} amount={sums.credit_egp} tone="success" />
        <Sum label={t(`${M}.seller.sums.debt`)} amount={sums.debt_egp} tone="danger" />
        <Sum label={t(`${M}.seller.sums.settled`)} amount={sums.settled_egp} />
      </dl>
      <Debt account={account} />
      <PayoutAccount key={account.payout_account?.address ?? ""} account={account} />
      {empty ? <StatePanel title={t(`${M}.seller.empty.title`)} body={t(`${M}.seller.empty.body`)} /> : null}
      {account.orders.length > 0 ? (
        <section className="flex flex-col gap-sm">
          <SectionTitle>{t(`${M}.seller.ordersTitle`)}</SectionTitle>
          {account.orders.map((o) => <OrderAccount key={o.order_id} order={o} side="seller" open={account.orders.length === 1} />)}
        </section>
      ) : null}
      {account.history_total > 0 ? (
        <section className="flex flex-col gap-sm">
          <SectionTitle>{t(`${M}.seller.historyTitle`)}</SectionTitle>
          {account.history.map((s) => <SettlementRow key={s.id} item={s} side="seller" />)}
          <PageLinks page={page} total={account.history_total} hrefFor={(n) => `/showroom/marketplace/account?page=${n}`} />
        </section>
      ) : null}
    </div>
  );
}

/** The debt, where to send it, and the receipt. */
function Debt({ account }: { account: SellerAccount }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AccountError | null>(null);
  const [sent, setSent] = useState(false);
  const { sums, pending } = account;

  async function send(picked: File | undefined) {
    if (!picked) return;
    setError(null);
    if (!(MARKETPLACE_IMAGE_ALLOWED_TYPES as readonly string[]).includes(picked.type)) return setError("image_type_invalid");
    if (picked.size > MARKETPLACE_IMAGE_MAX_BYTES) return setError("file_too_large");
    setBusy(true);
    try {
      const ticket = await requestDebtReceiptUploadAction(account.organization_id, picked.type, picked.size);
      if (!ticket.ok) return setError(ticket.code);
      try {
        await uploadWithGrant(ticket.grant, picked, { namespace: "marketplace", key: ticket.objectKey });
      } catch {
        return setError("upload_failed");
      }
      const done = await confirmDebtReceiptAction(ticket.proofId, ticket.objectKey, sums.debt_egp);
      if (!done.ok) return setError(done.code);
      setSent(true);
      router.refresh();
    } catch {
      setError("unexpected");
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  }

  const status = <p role="status" className={sent ? "text-body font-medium text-success" : "sr-only"}>{sent ? t(`${M}.seller.uploaded`) : null}</p>;
  if (sums.debt_egp <= 0 && !pending) return status;
  return (
    <Card className="flex flex-col gap-sm">
      {status}
      {pending && !sent ? <p className="text-body text-fg">{t(`${M}.seller.reviewing`, { amount: formatMoney(pending.amount_egp, locale) })}</p> : null}
      {sums.debt_egp > 0 ? (
        <>
          <SectionTitle>{t(`${M}.seller.debtTitle`, { amount: formatMoney(sums.debt_egp, locale) })}</SectionTitle>
          {sums.breach ? <p className="rounded-md bg-danger/10 p-sm text-body text-danger">{t(`${M}.seller.stopped.${sums.action}`)}</p> : null}
          {pending ? null : (
            <>
              <p className="text-body text-fg">{t(`${M}.seller.transfer`, { amount: formatMoney(sums.debt_egp, locale), date: formatDate(sums.debt_due_on, locale) })}</p>
              {account.aladdin_account ? (
                <p className="rounded-md bg-surface-2 p-md text-body">
                  <span className="block break-all font-semibold text-fg"><bdi dir="ltr">{account.aladdin_account.address}</bdi></span>
                  <span className="block text-fg-secondary"><bdi>{account.aladdin_account.name}</bdi></span>
                </p>
              ) : null}
              {sums.breach || sums.action === "notice" ? null : <p className="text-label text-fg-secondary">{t(`${M}.seller.afterwards.${sums.action}`)}</p>}
              {sums.auto_deduct ? <p className="text-label text-fg-secondary">{t(`${M}.seller.deductNote`)}</p> : null}
              {account.can_edit ? (
                <div>
                  <input ref={file} type="file" className="sr-only" tabIndex={-1} aria-hidden="true" accept={MARKETPLACE_IMAGE_ALLOWED_TYPES.join(",")} data-testid="receipt-file" onChange={(e) => void send(e.target.files?.[0])} />
                  <Button disabled={busy} onClick={() => file.current?.click()}>{t(`${M}.seller.${busy ? "uploading" : "upload"}`)}</Button>
                </div>
              ) : <p className="text-label text-fg-secondary">{t(`${M}.seller.ownerOnly`)}</p>}
            </>
          )}
        </>
      ) : null}
      {error ? <InlineError>{t(`${M}.errors.${error}`)}</InlineError> : null}
    </Card>
  );
}

/** Where Aladdin sends the showroom's money. */
function PayoutAccount({ account }: { account: SellerAccount }) {
  const { t } = useI18n();
  const router = useRouter();
  const id = useId();
  const saved = account.payout_account;
  const [editing, setEditing] = useState(!saved);
  const [address, setAddress] = useState(saved?.address ?? "");
  const [name, setName] = useState(saved?.name ?? "");
  const [error, setError] = useState<AccountError | null>(null);
  const [pending, start] = useTransition();
  const form = editing && account.can_edit;

  function save() {
    if (!addressIsValid(address)) return setError("instapay_address_required");
    if (!nameIsValid(name)) return setError("instapay_name_required");
    setError(null);
    start(async () => {
      const result = await savePayoutAccountAction(account.organization_id, address, name).catch(() => ({ ok: false as const, code: "unexpected" as const }));
      if (!result.ok) return setError(result.code);
      setEditing(false);
      router.refresh();
    });
  }

  return (
    <Card className="flex flex-col gap-sm">
      <SectionTitle>{t(`${M}.seller.accountTitle`)}</SectionTitle>
      <p className={saved ? "text-body text-fg-secondary" : "text-body text-warning"}>{t(`${M}.seller.${saved ? "accountHint" : "accountMissing"}`)}</p>
      {form ? (
        <form className="grid gap-md tablet:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <LabeledField label={t(`${M}.seller.address`)} htmlFor={`${id}-address`}>
            <Input id={`${id}-address`} dir="ltr" autoComplete="off" maxLength={100} value={address} onChange={(e) => setAddress(e.target.value)} />
          </LabeledField>
          <LabeledField label={t(`${M}.seller.name`)} htmlFor={`${id}-name`}>
            <Input id={`${id}-name`} dir="auto" autoComplete="off" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </LabeledField>
          <div className="flex flex-wrap gap-sm tablet:col-span-2">
            <Button type="submit" size="sm" disabled={pending}>{t(`${M}.seller.save`)}</Button>
            {saved ? <Button size="sm" variant="outline" disabled={pending} onClick={() => { setEditing(false); setError(null); setAddress(saved.address); setName(saved.name ?? ""); }}>{t(`${M}.no`)}</Button> : null}
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-sm">
          {saved ? (
            <p className="min-w-0 text-body">
              <span className="block break-all font-semibold text-fg"><bdi dir="ltr">{saved.address}</bdi></span>
              <span className="block text-fg-secondary"><bdi>{saved.name}</bdi></span>
            </p>
          ) : null}
          {account.can_edit ? <Button size="sm" variant="outline" onClick={() => setEditing(true)}>{t(`${M}.seller.edit`)}</Button> : <p className="text-label text-fg-secondary">{t(`${M}.seller.ownerOnly`)}</p>}
        </div>
      )}
      {error ? <InlineError>{t(`${M}.errors.${error}`)}</InlineError> : null}
    </Card>
  );
}
