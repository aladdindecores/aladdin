"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n/context";
import { Checkbox, Input, LabeledField, Select, Textarea } from "@/components/ui/controls";
import {
  DISCOUNT_TYPES,
  PAYMENT_TERMS,
  TAX_MODES,
  type CommercialTerms,
  type TermsDraft,
} from "@/features/commerce/quotation-terms";

/** The terms part of the draft quotation form. What changes the total lives in the parent, which shows it while typing. */
export function TermsFields({
  terms,
  draft,
  onChange,
  errors,
}: {
  terms: CommercialTerms;
  draft: TermsDraft;
  onChange: (patch: Partial<TermsDraft>) => void;
  errors: Record<string, string>;
}) {
  const { t } = useI18n();
  const [payment, setPayment] = useState(terms.payment_terms ?? "");
  const error = (key: string) => (errors[key] ? t(errors[key]) : undefined);
  const numeric = (key: string) => ({ id: key, name: key, type: "number", min: "0", step: "0.01", dir: "ltr" as const, "aria-invalid": errors[key] ? true : undefined });
  const optional = t("common.optional");

  return (
    <fieldset className="grid gap-md border-t pt-md tablet:grid-cols-2">
      <legend className="sr-only">{t("commerce.terms.title")}</legend>

      <LabeledField label={t("commerce.terms.discount")} htmlFor="discountType" optional={optional}>
        <Select id="discountType" name="discountType" value={draft.discountType} onChange={(e) => onChange({ discountType: e.target.value, discountValue: "" })}>
          <option value="">{t("commerce.terms.noDiscount")}</option>
          {DISCOUNT_TYPES.map((k) => <option key={k} value={k}>{t(`commerce.terms.discountTypes.${k}`)}</option>)}
        </Select>
      </LabeledField>
      {draft.discountType ? (
        <LabeledField label={t(`commerce.terms.discountValue.${draft.discountType}`)} htmlFor="discountValue" error={error("discountValue")}>
          <Input {...numeric("discountValue")} value={draft.discountValue} onChange={(e) => onChange({ discountValue: e.target.value })} />
        </LabeledField>
      ) : <div className="hidden tablet:block" />}

      <LabeledField
        label={t("commerce.terms.transportEgp")}
        htmlFor="transportAmount"
        optional={optional}
        hint={t("commerce.terms.transportHint")}
        error={error("transportAmount")}
      >
        <Input {...numeric("transportAmount")} value={draft.transportAmount} onChange={(e) => onChange({ transportAmount: e.target.value })} />
      </LabeledField>
      <div className="hidden tablet:block" />

      <LabeledField label={t("commerce.terms.tax")} htmlFor="taxMode" optional={optional}>
        <Select id="taxMode" name="taxMode" value={draft.taxMode} onChange={(e) => onChange({ taxMode: e.target.value })}>
          <option value="">{t("commerce.terms.notStated")}</option>
          {TAX_MODES.map((k) => <option key={k} value={k}>{t(`commerce.terms.taxModes.${k}`)}</option>)}
        </Select>
      </LabeledField>
      {draft.taxMode === "added" ? (
        <div className="flex flex-col gap-sm">
          <LabeledField label={t("commerce.terms.taxRate")} htmlFor="taxRate" error={error("taxRate")}>
            <Input {...numeric("taxRate")} value={draft.taxRate} onChange={(e) => onChange({ taxRate: e.target.value })} />
          </LabeledField>
          <Checkbox id="taxOnTransport" name="taxOnTransport" checked={draft.taxOnTransport} onChange={(taxOnTransport) => onChange({ taxOnTransport })}>
            {t("commerce.terms.taxOnTransport")}
          </Checkbox>
        </div>
      ) : <div className="hidden tablet:block" />}

      <LabeledField label={t("commerce.terms.payment")} htmlFor="paymentTerms" optional={optional}>
        <Select id="paymentTerms" name="paymentTerms" value={payment} onChange={(e) => setPayment(e.target.value)}>
          <option value="">{t("commerce.terms.notStated")}</option>
          {PAYMENT_TERMS.map((k) => <option key={k} value={k}>{t(`commerce.terms.payments.${k}`)}</option>)}
        </Select>
      </LabeledField>
      {payment === "advance_balance" ? (
        <LabeledField label={t("commerce.terms.advancePercent")} htmlFor="paymentAdvancePercent" error={error("paymentAdvancePercent")}>
          <Input {...numeric("paymentAdvancePercent")} defaultValue={terms.payment_advance_percent ?? ""} />
        </LabeledField>
      ) : payment === "credit" ? (
        <LabeledField label={t("commerce.terms.creditDays")} htmlFor="paymentCreditDays" error={error("paymentCreditDays")}>
          <Input {...numeric("paymentCreditDays")} min="1" max="365" step="1" defaultValue={terms.payment_credit_days ?? ""} />
        </LabeledField>
      ) : <div className="hidden tablet:block" />}

      <div className="tablet:col-span-2">
        <LabeledField label={t("commerce.terms.paymentNote")} htmlFor="paymentNote" optional={optional} error={error("paymentNote")}>
          <Textarea id="paymentNote" name="paymentNote" maxLength={1000} rows={2} defaultValue={terms.payment_note ?? ""} />
        </LabeledField>
      </div>
    </fieldset>
  );
}
