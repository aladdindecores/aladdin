import type { Database } from "@/types/database.types";

type QuotationColumns = Database["public"]["Tables"]["quotations"]["Row"];

/** Discount, transport, tax and payment terms. A quotation carries them, and its order keeps a frozen copy in the same columns. */
export type CommercialTerms = Pick<
  QuotationColumns,
  | "subtotal" | "total"
  | "discount_type" | "discount_value" | "discount_amount"
  | "transport_amount"
  | "tax_mode" | "tax_rate" | "tax_on_transport" | "tax_amount"
  | "payment_terms" | "payment_advance_percent" | "payment_credit_days" | "payment_note"
>;

export const DISCOUNT_TYPES = ["percent", "amount"] as const;
export const TAX_MODES = ["added", "included", "none"] as const;
export const PAYMENT_TERMS = ["advance_full", "advance_balance", "on_delivery", "credit", "other"] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];
export type TaxMode = (typeof TAX_MODES)[number];
export type PaymentTerms = (typeof PAYMENT_TERMS)[number];

/** The standard VAT rate in Egypt, offered as a starting value; the supplier can change it. */
export const SUGGESTED_TAX_RATE = "14";
const MONEY_MAX = 1_000_000_000;

const oneOf = <T extends string>(list: readonly T[], value: string | null | undefined): T | undefined =>
  list.find((x) => x === value);

/** Rounded to piastres, half up like Postgres. The inner step drops binary noise such as 1.005 * 100 = 100.49999. */
export const round2 = (n: number): number => Math.round(Number((n * 100).toFixed(4))) / 100;

/** What the supplier has typed so far, as the inputs hold it. */
export type TermsDraft = {
  discountType: string;
  discountValue: string;
  transportAmount: string;
  taxMode: string;
  taxRate: string;
  taxOnTransport: boolean;
};

export function termsDraft(q: CommercialTerms): TermsDraft {
  return {
    discountType: q.discount_type ?? "",
    discountValue: q.discount_type ? String(q.discount_value) : "",
    transportAmount: q.transport_amount === null ? "" : String(q.transport_amount),
    taxMode: q.tax_mode ?? "",
    taxRate: q.tax_rate === null ? SUGGESTED_TAX_RATE : String(q.tax_rate),
    taxOnTransport: q.tax_on_transport,
  };
}

/** A preview while typing. `app.recompute_quotation_totals` is the authority; this repeats its arithmetic. */
export function previewTotals(subtotal: number, d: TermsDraft) {
  const n = (v: string) => Math.max(Number(v) || 0, 0);
  const discount =
    d.discountType === "percent" ? round2((subtotal * n(d.discountValue)) / 100)
    : d.discountType === "amount" ? Math.min(round2(n(d.discountValue)), subtotal)
    : 0;
  const transport = round2(n(d.transportAmount));
  const tax =
    d.taxMode === "added" ? round2(((subtotal - discount + (d.taxOnTransport ? transport : 0)) * round2(n(d.taxRate))) / 100) : 0;
  return { discount, transport, tax, total: round2(subtotal - discount + transport + tax) };
}

export type TermsInput = {
  discountType?: DiscountType;
  discountValue?: number;
  transportAmount?: number;
  taxMode?: TaxMode;
  taxRate?: number;
  taxOnTransport?: boolean;
  paymentTerms?: PaymentTerms;
  paymentAdvancePercent?: number;
  paymentCreditDays?: number;
  paymentNote?: string;
};

/** Reads the terms from the form. Only the value that belongs to the chosen option is read; the rest is dropped. */
export function parseTerms(fd: FormData): { terms: TermsInput; fieldErrors: Record<string, string> } {
  const text = (key: string) => String(fd.get(key) ?? "").trim();
  const fieldErrors: Record<string, string> = {};
  const number = (key: string, ok: (n: number) => boolean, message: string): number | undefined => {
    const raw = text(key);
    const value = raw === "" ? NaN : round2(Number(raw));
    if (Number.isFinite(value) && ok(value)) return value;
    fieldErrors[key] = `commerce.validation.${message}`;
    return undefined;
  };
  const percent = (n: number) => n > 0 && n < 100;

  const terms: TermsInput = {
    discountType: oneOf(DISCOUNT_TYPES, text("discountType")),
    taxMode: oneOf(TAX_MODES, text("taxMode")),
    paymentTerms: oneOf(PAYMENT_TERMS, text("paymentTerms")),
    paymentNote: text("paymentNote") || undefined,
  };
  if (terms.discountType === "percent") terms.discountValue = number("discountValue", percent, "percentRange");
  if (terms.discountType === "amount") terms.discountValue = number("discountValue", (n) => n > 0 && n <= MONEY_MAX, "discountPositive");
  if (text("transportAmount") !== "") terms.transportAmount = number("transportAmount", (n) => n >= 0 && n <= MONEY_MAX, "transportPositive");
  if (terms.taxMode === "added") {
    terms.taxRate = number("taxRate", (n) => n > 0 && n <= 100, "taxRateRange");
    terms.taxOnTransport = fd.has("taxOnTransport");
  }
  if (terms.paymentTerms === "advance_balance") terms.paymentAdvancePercent = number("paymentAdvancePercent", percent, "percentRange");
  if (terms.paymentTerms === "credit")
    terms.paymentCreditDays = number("paymentCreditDays", (n) => Number.isInteger(n) && n >= 1 && n <= 365, "creditDaysRange");
  if ((terms.paymentNote?.length ?? 0) > 1000) fieldErrors.paymentNote = "commerce.validation.paymentNoteLong";
  return { terms, fieldErrors };
}
