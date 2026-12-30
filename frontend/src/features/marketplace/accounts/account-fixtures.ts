import type { AccountList, AccountOrder, SellerAccount, Settlement, ShowroomAccount } from "./account-model";

/** The numbers of the approved design: products 9,800, commission 5%. Shared by the tests of both screens. */
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const ORG = ID(1);

export const order = (over: Partial<AccountOrder> = {}, share: Partial<NonNullable<AccountOrder["share"]>> = {}): AccountOrder => ({
  order_id: ID(10),
  order_number: "ALD-20261201-0010",
  delivered_at: "2026-12-10T10:00:00Z",
  state: "ready",
  pay_on: "2026-12-31",
  net_egp: 9310,
  taken_egp: 0,
  amount_egp: 9310,
  adjust_egp: 0,
  share: { products_egp: 9800, commission_percent: 5, commission_egp: 490, delivered_by: "aladdin", delivery_egp: 0, free_delivery_egp: 0, cash_by_seller_egp: 0, net_egp: 9310, ...share },
  ...over,
});
export const cashOrder = order(
  { order_id: ID(11), order_number: "ALD-20261202-0011", state: "owed", net_egp: -490, amount_egp: -490 },
  { delivered_by: "seller", delivery_egp: 200, cash_by_seller_egp: 10000, net_egp: -490 },
);
export const settlement = (over: Partial<Settlement> = {}): Settlement => ({
  id: ID(20), direction: "payout", amount_egp: 9310, state: "confirmed", reference: "IP-884512", account_address: "alnoor@instapay", account_name: "Al Noor", note: null,
  created_at: "2026-12-17T10:00:00Z", closed_at: "2026-12-17T10:00:00Z", receipt_key: null,
  orders: [{ order_id: ID(12), order_number: "ALD-20261120-0012", amount_egp: 9310 }], ...over,
});
export const receipt = settlement({ id: ID(21), direction: "debt", amount_egp: 490, state: "pending", closed_at: null, reference: null, receipt_key: `proofs/${ORG}/${ID(21)}.png`, orders: [{ order_id: ID(11), order_number: "ALD-20261202-0011", amount_egp: -490 }] });

export const showroom = (over: Partial<ShowroomAccount> = {}, sums: Partial<ShowroomAccount["sums"]> = {}): ShowroomAccount => ({
  organization_id: ORG,
  seller_name: "معرض النور للأثاث",
  sums: { ready_egp: 9310, waiting_egp: 0, held_egp: 0, owed_egp: 0, deducted_egp: 0, credit_egp: 9310, payout_egp: 9310, debt_egp: 0, pending_egp: 0, settled_egp: 9310, next_pay_on: null, debt_due_on: null, auto_deduct: true, action: "stop_cash", breach: null, ...sums },
  payout_account: { address: "alnoor@instapay", name: "Al Noor" },
  pending: null,
  orders: [order()],
  ...over,
});
export const owing = (over: Partial<ShowroomAccount> = {}, sums: Partial<ShowroomAccount["sums"]> = {}) =>
  showroom({ orders: [cashOrder], ...over }, { ready_egp: 0, credit_egp: 0, payout_egp: 0, owed_egp: 490, debt_egp: 490, debt_due_on: "2027-01-07", ...sums });
export const seller = (base: ShowroomAccount, over: Partial<SellerAccount> = {}): SellerAccount => ({
  ...base, can_edit: true, aladdin_account: { address: "aladdin@instapay", name: "Aladdin" }, history_total: 1, history: [settlement()], ...over,
});
export const list = (accounts: ShowroomAccount[], over: Partial<AccountList> = {}): AccountList => ({ counts: { pay: 1, owed: 1, receipts: 0 }, total: accounts.length, accounts, settlements: [], ...over });
