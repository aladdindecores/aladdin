"use client";

import Link from "next/link";
import { startTransition, useActionState, useState, type FormEvent } from "react";
import { useI18n } from "@/lib/i18n/context";
import type { Locale } from "@/lib/i18n/locales";
import {
  saveQuotationDraftAction,
  decideQuotationAction,
  withdrawQuotationAction,
  type FormState,
} from "@/server/actions/commerce-forms";
import { createOrderAction } from "@/server/actions/execution-forms";
import { Card, SectionTitle, Field, InlineError, InlineSuccess } from "@/components/ui/primitives";
import { Input, Textarea, LabeledField, SubmitButton, Button } from "@/components/ui/controls";
import { ReceiptIcon, CheckIcon, XIcon } from "@/components/ui/icons";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { QuotationStatusBadge, ReadyForOrderBadge } from "@/features/commerce/badges";
import { OpenConversationButton } from "@/features/chat/open-conversation-button";
import { formatDate, formatDateTime } from "@/lib/ui/format";
import { formatMoney, formatQuantity, isQuotationExpired } from "@/features/commerce/constants";
import { previewTotals, round2, termsDraft } from "@/features/commerce/quotation-terms";
import { StoredTotalRows, TermsSummary, TotalRows } from "@/features/commerce/terms-summary";
import { TermsFields } from "@/features/commerce/terms-fields";
import type { QuotationRow, QuotationItemRow } from "@/server/queries/commerce";
import { useNavBase } from "@/components/layout/workspace-nav";

const initial: FormState = { ok: false };

type Role = {
  isSupplier: boolean;
  canRespond: boolean;
  isRequester: boolean;
  canDecide: boolean;
  canCreateOrder: boolean;
};

export function QuotationDetail({
  quotation,
  items,
  supplierName,
  requesterName,
  rfqTitle,
  rfqId,
  role,
  orderId,
  today,
  locale,
}: {
  quotation: QuotationRow;
  items: QuotationItemRow[];
  supplierName: string;
  requesterName: string;
  rfqTitle: string;
  rfqId: string;
  role: Role;
  orderId: string | null;
  /** Today in Egypt (YYYY-MM-DD), read on the server so both renders agree. */
  today: string;
  locale: Locale;
}) {
  const b2b = useNavBase();
  const { t } = useI18n();
  const isDraft = quotation.status === "draft";
  const expired = isQuotationExpired(quotation, today);
  const supplierEditing = isDraft && role.isSupplier && role.canRespond;
  const requesterDeciding =
    quotation.status === "submitted" && role.isRequester && role.canDecide;
  const canWithdraw = quotation.status === "submitted" && role.isSupplier && role.canRespond;

  return (
    <div className="flex flex-col gap-lg">
      {/* Header */}
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-md">
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2.5">
              <h1 className="text-headline text-fg">{t("commerce.quotation.forRfq", { rfq: rfqTitle })}</h1>
              <QuotationStatusBadge status={quotation.status} expired={expired} />
              {quotation.status === "accepted" ? <ReadyForOrderBadge /> : null}
            </div>
            <Link href={`${b2b}/rfqs/${rfqId}`} className="text-label text-fg-secondary hover:text-fg">
              {t("commerce.quotation.viewRfq")}
            </Link>
          </div>
          {/* One chat entry per screen, for either party. Hidden on drafts — a
              draft quotation is private to the supplier pricing it
              (chat-core.md §10.1). */}
          {quotation.status !== "draft" ? (
            <OpenConversationButton subjectType="quotation" subjectId={quotation.id} />
          ) : null}
        </div>
        <dl className="mt-md grid grid-cols-2 gap-md tablet:grid-cols-4">
          <Field label={t("commerce.rfq.supplier")}>{supplierName}</Field>
          <Field label={t("commerce.rfq.requester")}>{requesterName}</Field>
          <Field label={t("commerce.quotation.validity")}>{formatDate(quotation.validity_date, locale)}</Field>
          <Field label={t("commerce.quotation.submittedAt")}>{formatDateTime(quotation.submitted_at, locale)}</Field>
        </dl>
      </Card>

      {/* READY FOR ORDER handoff → create (or open) the order */}
      {quotation.status === "accepted" ? (
        <div
          role="status"
          className="flex flex-col items-center gap-md rounded-md border border-success/40 bg-success/10 px-lg py-md text-center"
        >
          <div>
            <p className="text-title font-semibold text-success">{t("commerce.readyForOrder")}</p>
            <p className="mt-1 text-body text-fg-secondary">{t("commerce.readyForOrderBody")}</p>
          </div>
          {orderId ? (
            <Link href={`${b2b}/orders/${orderId}`}>
              <Button variant="accent">{t("commerce.viewOrder")}</Button>
            </Link>
          ) : role.isRequester && role.canCreateOrder ? (
            <CreateOrderForm quotationId={quotation.id} />
          ) : null}
        </div>
      ) : null}

      {/* Lines */}
      <Card>
        <SectionTitle icon={<ReceiptIcon size={18} />}>{t("commerce.quotation.lines")}</SectionTitle>
        {supplierEditing ? (
          <PricingForm quotation={quotation} items={items} today={today} locale={locale} />
        ) : (
          <>
            <ReadOnlyLines items={items} quotation={quotation} locale={locale} />
            <TermsSummary terms={quotation} />
          </>
        )}
        {/* While editing, the note is already in the form above. */}
        {quotation.note && !supplierEditing ? (
          <div className="mt-md border-t pt-md">
            <p className="text-label text-fg-muted">{t("commerce.quotation.note")}</p>
            <p className="mt-0.5 whitespace-pre-wrap text-body text-fg">{quotation.note}</p>
          </div>
        ) : null}
      </Card>

      {/* The supplier may take a sent quotation back until the buyer decides. */}
      {canWithdraw ? (
        <Card>
          <SectionTitle>{t("commerce.quotation.supplierActions")}</SectionTitle>
          <p className="mb-md mt-1 text-label text-fg-muted">
            {t(expired ? "commerce.quotation.withdrawExpiredHint" : "commerce.quotation.withdrawHint")}
          </p>
          <ConfirmDialog
            trigger={t("commerce.quotation.withdraw")}
            title={t("commerce.quotation.withdrawTitle")}
            body={t("commerce.quotation.withdrawBody")}
            confirmLabel={t("commerce.quotation.withdraw")}
            formAction={withdrawQuotationAction}
          >
            <input type="hidden" name="quotationId" value={quotation.id} />
            <input type="hidden" name="expectedVersion" value={quotation.version} />
          </ConfirmDialog>
        </Card>
      ) : null}

      {/* Requester decision */}
      {requesterDeciding ? (
        <Card>
          <SectionTitle>{t("commerce.quotation.decideActions")}</SectionTitle>
          <p className="mt-1 text-label text-fg-muted">{t(expired ? "commerce.quotation.expiredHint" : "commerce.quotation.decideHint")}</p>
          <div className="mt-md flex flex-wrap items-center gap-md">
            {expired ? null : <DecideForm quotationId={quotation.id} version={quotation.version} accept />}
            <DecideForm quotationId={quotation.id} version={quotation.version} accept={false} />
          </div>
        </Card>
      ) : null}
    </div>
  );
}

// ---- lines -----------------------------------------------------------------
function ReadOnlyLines({
  items,
  quotation,
  locale,
}: {
  items: QuotationItemRow[];
  quotation: QuotationRow;
  locale: Locale;
}) {
  const { t } = useI18n();
  return (
    <div className="mt-md overflow-x-auto">
      <table className="w-full min-w-[32rem] border-collapse text-body">
        <thead>
          <tr className="border-b text-label text-fg-muted">
            <th className="px-2 py-2 text-start font-medium">{t("commerce.fields.name")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("commerce.rfq.quantity")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("commerce.quotation.unitPrice")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("commerce.quotation.lineTotal")}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => (
            <tr key={it.id} className="border-b last:border-0">
              <td className="px-2 py-2.5 font-medium text-fg">{it.product_name}</td>
              <td className="px-2 py-2.5 text-end tabular-nums">
                <bdi dir="ltr">
                  {formatQuantity(it.quantity, locale)} {t(`commerce.units.${it.unit}`)}
                </bdi>
              </td>
              <td className="px-2 py-2.5 text-end tabular-nums"><bdi dir="ltr">{formatMoney(it.unit_price, locale)}</bdi></td>
              <td className="px-2 py-2.5 text-end font-medium tabular-nums">
                <bdi dir="ltr">
                  {formatMoney(it.line_total, locale)}
                </bdi>
              </td>
            </tr>
          ))}
        </tbody>
        <StoredTotalRows terms={quotation} totalLabel={t("commerce.quotation.total")} locale={locale} />
      </table>
    </div>
  );
}

function PricingForm({
  quotation,
  items,
  today,
  locale,
}: {
  quotation: QuotationRow;
  items: QuotationItemRow[];
  today: string;
  locale: Locale;
}) {
  const { t } = useI18n();
  const [state, action, pending] = useActionState(saveQuotationDraftAction, initial);
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((it) => [it.id, Number(it.unit_price) > 0 ? String(it.unit_price) : ""])),
  );
  const fe = state.fieldErrors ?? {};
  // The database's own arithmetic: the unit price is rounded to piastres, then the line.
  const lineTotal = (it: QuotationItemRow) => round2(round2(Number(prices[it.id]) || 0) * Number(it.quantity));
  const subtotal = round2(items.reduce((sum, it) => sum + lineTotal(it), 0));
  const [terms, setTerms] = useState(() => termsDraft(quotation));
  const totals = previewTotals(subtotal, terms);

  // Dispatched by hand because React resets a form after its action, which would drop what was typed when a send is refused.
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const pressed = (e.nativeEvent as SubmitEvent).submitter;
    if (pressed instanceof HTMLButtonElement && pressed.name) fd.set(pressed.name, pressed.value);
    startTransition(() => action(fd));
  };
  return (
    <form action={action} onSubmit={onSubmit} className="mt-md flex flex-col gap-md" noValidate>
      <input type="hidden" name="quotationId" value={quotation.id} />
      <input type="hidden" name="expectedVersion" value={quotation.version} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] border-collapse text-body">
          <thead>
            <tr className="border-b text-label text-fg-muted">
              <th className="px-2 py-2 text-start font-medium">{t("commerce.fields.name")}</th>
              <th className="px-2 py-2 text-end font-medium">{t("commerce.rfq.quantity")}</th>
              <th className="px-2 py-2 text-end font-medium">{t("commerce.quotation.unitPrice")}</th>
              <th className="px-2 py-2 text-end font-medium">{t("commerce.quotation.lineTotal")}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.id} className="border-b last:border-0">
                <td className="px-2 py-2.5 font-medium text-fg">{it.product_name}</td>
                <td className="px-2 py-2.5 text-end tabular-nums">
                  <bdi dir="ltr">
                    {formatQuantity(it.quantity, locale)} {t(`commerce.units.${it.unit}`)}
                  </bdi>
                </td>
                <td className="px-2 py-2.5 text-end">
                  <Input
                    name={`price_${it.id}`}
                    type="number"
                    min="0"
                    step="0.01"
                    value={prices[it.id] ?? ""}
                    onChange={(e) => {
                      const { value } = e.target;
                      setPrices((p) => ({ ...p, [it.id]: value }));
                    }}
                    placeholder="0.00"
                    dir="ltr"
                    className="min-h-9 w-28 text-end"
                    aria-label={t("commerce.quotation.unitPriceFor", { product: it.product_name })}
                    aria-invalid={fe[`price_${it.id}`] ? true : undefined}
                  />
                </td>
                <td className="px-2 py-2.5 text-end tabular-nums text-fg-secondary">
                  <bdi dir="ltr">
                    {formatMoney(lineTotal(it), locale)}
                  </bdi>
                </td>
              </tr>
            ))}
          </tbody>
          <TotalRows
            {...totals}
            subtotal={subtotal}
            discountPercent={terms.discountType === "percent" ? Number(terms.discountValue) || 0 : null}
            taxRate={Number(terms.taxRate) || 0}
            totalLabel={t("commerce.quotation.currentTotal")}
            locale={locale}
          />
        </table>
      </div>

      <TermsFields terms={quotation} draft={terms} onChange={(patch) => setTerms((d) => ({ ...d, ...patch }))} errors={fe} />

      <div className="grid gap-md tablet:grid-cols-2">
        <LabeledField label={t("commerce.quotation.validity")} htmlFor="validityDate" optional={t("common.optional")}>
          <Input
            id="validityDate"
            name="validityDate"
            type="date"
            min={today}
            dir="ltr"
            defaultValue={quotation.validity_date ?? ""}
          />
        </LabeledField>
        <div className="tablet:col-span-2">
          <LabeledField label={t("commerce.quotation.note")} htmlFor="note" optional={t("common.optional")}>
            <Textarea id="note" name="note" maxLength={2000} defaultValue={quotation.note ?? ""} />
          </LabeledField>
        </div>
      </div>

      <p className="text-label text-fg-muted">{t("commerce.quotation.submitHint")}</p>
      <div className="flex flex-wrap items-center gap-md">
        {/* Save comes first: it is the button the Enter key presses. */}
        <Button type="submit" variant="outline" disabled={pending} aria-busy={pending}>
          {t("commerce.quotation.savePrices")}
        </Button>
        <Button type="submit" name="intent" value="send" variant="accent" disabled={pending} aria-busy={pending}>
          {t(pending ? "common.saving" : "commerce.quotation.submit")}
        </Button>
        {state.code ? (
          state.ok ? <InlineSuccess>{t(state.code)}</InlineSuccess> : <InlineError>{t(state.code)}</InlineError>
        ) : null}
      </div>
    </form>
  );
}

// ---- action forms ----------------------------------------------------------
function CreateOrderForm({ quotationId }: { quotationId: string }) {
  const { t } = useI18n();
  const [state, action] = useActionState(createOrderAction, initial);
  return (
    <form action={action} className="flex flex-col items-center gap-1">
      <input type="hidden" name="quotationId" value={quotationId} />
      <SubmitButton variant="accent" pendingLabel={t("common.saving")}>
        {t("commerce.createOrder")}
      </SubmitButton>
      {state.code && !state.ok ? <InlineError>{t(state.code)}</InlineError> : null}
    </form>
  );
}

function DecideForm({
  quotationId,
  version,
  accept,
}: {
  quotationId: string;
  version: number;
  accept: boolean;
}) {
  const { t } = useI18n();
  const [state, action] = useActionState(decideQuotationAction, initial);
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="quotationId" value={quotationId} />
      <input type="hidden" name="expectedVersion" value={version} />
      <input type="hidden" name="accept" value={String(accept)} />
      <SubmitButton variant={accept ? "accent" : "danger"} pendingLabel={t("common.saving")}>
        <span className="inline-flex items-center gap-1.5">
          {accept ? <CheckIcon size={16} /> : <XIcon size={16} />}
          {accept ? t("commerce.quotation.accept") : t("commerce.quotation.reject")}
        </span>
      </SubmitButton>
      {state.code && !state.ok ? <InlineError>{t(state.code)}</InlineError> : null}
    </form>
  );
}
