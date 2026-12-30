/** The buyer receipts an admin works through (ADR-0046, stage 3): the shape of `admin_marketplace_receipts`. */
export const RECEIPT_TABS = ["review", "waiting", "refunds"] as const;
export type ReceiptTab = (typeof RECEIPT_TABS)[number];
/** The money to send back has its own page; its tab is a link there. */
export const REFUNDS_PAGE = "/admin/marketplace/refunds";
export const isReceiptTab = (v: unknown): v is ReceiptTab => RECEIPT_TABS.includes(v as ReceiptTab);

export type ReceiptItem = {
  order_id: string;
  order_number: string;
  buyer_name: string | null;
  seller_name: string | null;
  payment_method: "instapay_full" | "instapay_deposit";
  amount_egp: number;
  total_egp: number;
  placed_at: string;
  instapay_address: string | null;
  resubmit_due_at: string | null;
  receipt: { id: string; object_key: string; at: string } | null;
};
/** A count is null when the reader has no permission for that tab. */
export type ReceiptList = { counts: Record<ReceiptTab, number | null>; total: number; items: ReceiptItem[] };

export const RECEIPT_ERRORS = ["not_permitted", "proof_not_reviewable", "invalid_transition", "reference_required", "unexpected"] as const;
export type ReceiptError = (typeof RECEIPT_ERRORS)[number];

export function receiptErrorCode(error: { code?: string; message?: string }): ReceiptError {
  const code = /mp:([a-z_]+)/.exec(error.message ?? "")?.[1];
  return RECEIPT_ERRORS.find((known) => known === code) ?? (error.code === "42501" ? "not_permitted" : "unexpected");
}

export const REFERENCE_LIMITS = { min: 3, max: 200 } as const;
export const referenceIsValid = (v: string): boolean => v.trim().length >= REFERENCE_LIMITS.min && v.trim().length <= REFERENCE_LIMITS.max;
