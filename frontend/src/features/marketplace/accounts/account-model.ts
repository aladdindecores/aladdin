/** The account between Aladdin and a showroom (ADR-0046): the shapes of `marketplace_seller_account` and `admin_marketplace_accounts`. Amounts come ready from the database. */
export const ACCOUNT_TABS = ["pay", "owed", "done"] as const;
export type AccountTab = (typeof ACCOUNT_TABS)[number];
export const isAccountTab = (v: unknown): v is AccountTab => ACCOUNT_TABS.includes(v as AccountTab);

export const ACCOUNT_PAGE_SIZE = 20;

export type OwedAction = "stop_cash" | "stop_selling" | "notice";
export type AccountSums = {
  ready_egp: number;
  waiting_egp: number;
  held_egp: number;
  owed_egp: number;
  deducted_egp: number;
  /** All that is on its way to the showroom, now or later. */
  credit_egp: number;
  /** What Aladdin transfers now. */
  payout_egp: number;
  /** What the showroom must transfer. */
  debt_egp: number;
  pending_egp: number;
  settled_egp: number;
  next_pay_on: string | null;
  debt_due_on: string | null;
  auto_deduct: boolean;
  action: OwedAction;
  breach: "limit" | "late" | null;
};
export type OrderShare = {
  products_egp: number;
  commission_percent: number;
  commission_egp: number;
  delivered_by: "aladdin" | "seller" | "pickup";
  delivery_egp: number;
  free_delivery_egp: number;
  cash_by_seller_egp: number;
  net_egp: number;
};
/** ready: pay it now. waiting: its day has not come. held: a return or complaint is open. owed: the showroom owes it. buyer: cash it is sending back. */
export type AccountOrder = {
  order_id: string;
  order_number: string;
  delivered_at: string | null;
  state: "ready" | "waiting" | "held" | "owed" | "buyer";
  pay_on: string | null;
  net_egp: number;
  taken_egp: number;
  amount_egp: number;
  adjust_egp: number;
  /** null: the order never reached its buyer. */
  share: OrderShare | null;
};
export type InstapayAccount = { address: string; name: string | null };
export type Settlement = {
  id: string;
  direction: "payout" | "debt";
  amount_egp: number;
  state: "pending" | "confirmed" | "refused";
  reference: string | null;
  account_address: string | null;
  account_name: string | null;
  note: string | null;
  created_at: string;
  closed_at: string | null;
  receipt_key: string | null;
  orders: { order_id: string; order_number: string; amount_egp: number }[];
  seller_name?: string | null;
};
export type ShowroomAccount = {
  organization_id: string;
  seller_name: string | null;
  sums: AccountSums;
  payout_account: InstapayAccount | null;
  pending: Settlement | null;
  orders: AccountOrder[];
};
export type SellerAccount = ShowroomAccount & {
  can_edit: boolean;
  aladdin_account: InstapayAccount | null;
  history_total: number;
  history: Settlement[];
};
export type AccountList = {
  counts: { pay: number; owed: number; receipts: number };
  total: number;
  accounts: ShowroomAccount[];
  settlements: Settlement[];
};

export const ACCOUNT_ERRORS = [
  "not_permitted", "not_found", "amount_changed", "payout_account_missing", "reference_required", "invalid_transition", "receipt_pending", "nothing_owed",
  "upload_rate_limited", "image_type_invalid", "file_too_large", "upload_failed", "instapay_address_required", "instapay_name_required", "unexpected",
] as const;
export type AccountError = (typeof ACCOUNT_ERRORS)[number];

export function accountErrorCode(error: { code?: string; message?: string }): AccountError {
  const code = /mp:([a-z_]+)/.exec(error.message ?? "")?.[1];
  return ACCOUNT_ERRORS.find((known) => known === code) ?? (error.code === "42501" ? "not_permitted" : "unexpected");
}

export type BreakdownRow = { key: "products" | "commission" | "delivery" | "freeToBuyer" | "offeredDelivery" | "cash" | "adjust" | "refused" | "taken"; amount: number | null };
/** The lines that lead from an order to its amount. Only lines that say something are kept. */
export function breakdown(order: AccountOrder): BreakdownRow[] {
  const s = order.share;
  const rows: BreakdownRow[] = [];
  const add = (key: BreakdownRow["key"], amount: number) => { if (amount !== 0) rows.push({ key, amount }); };
  if (s) {
    add("products", s.products_egp);
    add("commission", -s.commission_egp);
    if (s.delivered_by === "seller" && s.delivery_egp === 0) rows.push({ key: "freeToBuyer", amount: null });
    add("delivery", s.delivery_egp);
    add("offeredDelivery", -s.free_delivery_egp);
    add("cash", -s.cash_by_seller_egp);
  }
  add(s ? "adjust" : "refused", order.adjust_egp);
  add("taken", -order.taken_egp);
  return rows;
}

const lengthIn = (v: string, min: number, max: number) => v.trim().length >= min && v.trim().length <= max;
export const REFERENCE_MAX = 200;
export const referenceIsValid = (v: string) => lengthIn(v, 3, REFERENCE_MAX);
export const addressIsValid = (v: string) => lengthIn(v, 3, 100);
export const nameIsValid = (v: string) => lengthIn(v, 2, 100);
