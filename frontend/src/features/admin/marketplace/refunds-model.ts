import type { MoneyReason } from "@/features/marketplace/returns/contract";

/** The money that goes back to buyers (ADR-0046, stage 6): the shape of `admin_marketplace_refunds`. */
export const REFUND_TABS = ["due", "done"] as const;
export type RefundTab = (typeof REFUND_TABS)[number];
export const isRefundTab = (v: unknown): v is RefundTab => REFUND_TABS.includes(v as RefundTab);

export const REFUND_REASONS = ["cancelled", "refused", "change_mind", "defect", "damage", "late"] as const satisfies readonly ("cancelled" | "refused" | MoneyReason)[];
export type RefundReason = (typeof REFUND_REASONS)[number];
export type Bearer = "seller" | "aladdin";

export type RefundItem = {
  /** null: a cancelled order, closed through the order itself */
  refund_id: string | null;
  order_id: string;
  order_number: string;
  return_id: string | null;
  return_number: string | null;
  reason: RefundReason;
  /** the reason the buyer chose, in its own words */
  reason_label_ar: string | null;
  reason_label_en: string | null;
  buyer_name: string | null;
  buyer_phone: string | null;
  seller_name: string | null;
  payment_method: string;
  due_at: string | null;
  done_at: string | null;
  /** The buyer's transfer was confirmed. */
  confirmed: boolean;
  paid_egp: number;
  deducted_egp: number;
  refund_egp: number;
  /** what Aladdin itself transfers */
  send_egp: number;
  seller_cash_egp: number;
  /** the showroom transfers its cash part to the buyer itself */
  seller_sends: boolean;
  seller_sent_at: string | null;
  seller_cash_due_at: string | null;
  /** the number of Aladdin's transfer, once sent */
  reference: string | null;
  exception: {
    open: boolean;
    full: boolean;
    bearer: Bearer | null;
    reason: string | null;
    rule: { refund_egp: number; deducted_egp: number; borne_egp: number; bearer: Bearer };
    all: { refund_egp: number; borne_egp: number };
  } | null;
  receipt_key: string | null;
};
export type RefundList = { counts: Record<RefundTab, number>; total: number; items: RefundItem[] };

export const REFUND_ERRORS = ["not_permitted", "reference_required", "reason_required", "refund_already_sent", "refund_not_lower", "invalid_transition", "unexpected"] as const;
export type RefundError = (typeof REFUND_ERRORS)[number];

export function refundErrorCode(error: { code?: string; message?: string }): RefundError {
  const code = /mp:([a-z_]+)/.exec(error.message ?? "")?.[1];
  return REFUND_ERRORS.find((known) => known === code) ?? (error.code === "42501" ? "not_permitted" : "unexpected");
}

/** What the admin still has to do: send a transfer, close a refund of nothing, or wait for the showroom's part. */
export function refundStep(item: Pick<RefundItem, "send_egp" | "refund_egp" | "reference">): "send" | "close" | "wait" {
  if (item.reference) return "wait";
  if (Number(item.send_egp) > 0) return "send";
  return Number(item.refund_egp) > 0 ? "wait" : "close";
}

export const REASON_LIMITS = { min: 3, max: 300 } as const;
