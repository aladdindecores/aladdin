import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/test/render";
import type { RefundItem, RefundTab } from "./refunds-model";

const cancelled = vi.fn();
const send = vi.fn();
const exception = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/server/actions/marketplace-receipts", () => ({ refundOrderAction: (...a: unknown[]) => cancelled(...a) }));
vi.mock("@/server/actions/marketplace-refunds", () => ({
  sendRefundAction: (...a: unknown[]) => send(...a),
  refundExceptionAction: (...a: unknown[]) => exception(...a),
}));

import { RefundsReview } from "./refunds-review";

const rule = { refund_egp: 890, deducted_egp: 110, borne_egp: 0, bearer: "aladdin" as const };
const item = (over: Partial<RefundItem> = {}): RefundItem => ({
  refund_id: "f1", order_id: "o1", order_number: "MP-000123", return_id: "r1", return_number: "RT-1", reason: "change_mind", reason_label_ar: "غيّرت رأيي", reason_label_en: "Changed my mind",
  buyer_name: "منى", buyer_phone: "+201000000000", seller_name: "معرض النور", payment_method: "instapay_full", due_at: "2027-01-05T08:00:00Z", done_at: null, confirmed: true,
  paid_egp: 1000, deducted_egp: 110, refund_egp: 890, send_egp: 890, seller_cash_egp: 0, seller_sends: false, seller_sent_at: null, seller_cash_due_at: null, reference: null,
  exception: { open: true, full: false, bearer: null, reason: null, rule, all: { refund_egp: 1000, borne_egp: 110 } }, receipt_key: null, ...over,
});
/** An order cancelled after its transfer: no return, no exception. */
const order = (over: Partial<RefundItem> = {}) =>
  item({ refund_id: null, return_id: null, return_number: null, reason: "cancelled", reason_label_ar: null, reason_label_en: null, deducted_egp: 0, refund_egp: 720, send_egp: 720, paid_egp: 720, exception: null, ...over });
const view = (items: RefundItem[], locale: "ar" | "en" = "en", tab: RefundTab = "due") =>
  renderWithI18n(<RefundsReview list={{ counts: { due: items.length, done: 0 }, total: items.length, items }} tab={tab} images={{}} />, locale);
const button = (name: string) => screen.getByRole("button", { name });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  for (const m of [cancelled, send, exception]) m.mockResolvedValue({ ok: true });
});

describe("a cancelled order", () => {
  it("sends money back only with a transfer number", async () => {
    view([order()]);
    expect(button("I sent the money")).toBeDisabled();
    // the money is known to have arrived, so "nothing came" is no answer
    expect(screen.queryByRole("button", { name: "No money came from the buyer" })).toBeNull();
    type("Refund transaction number", "IPN-77");
    fireEvent.click(button("I sent the money"));
    await waitFor(() => expect(cancelled).toHaveBeenCalledWith("o1", "IPN-77"));
    expect(send).not.toHaveBeenCalled();
  });

  it("can be closed when its money never came", async () => {
    view([order({ confirmed: false })]);
    fireEvent.click(button("No money came from the buyer"));
    expect(cancelled).not.toHaveBeenCalled();
    fireEvent.click(button("Yes, confirm"));
    await waitFor(() => expect(cancelled).toHaveBeenCalledWith("o1", null));
  });
});

describe("a returned order", () => {
  it("shows the sum and records the transfer of the refund", async () => {
    view([item()]);
    expect(screen.getByText("Shipping on the buyer").nextSibling).toHaveTextContent("110");
    expect(screen.getByText("We send the buyer").nextSibling).toHaveTextContent("890");
    type("Refund transaction number", "IPN-9");
    fireEvent.click(button("I sent the money"));
    await waitFor(() => expect(send).toHaveBeenCalledWith("f1", "IPN-9"));
    expect(await screen.findByText("MP-000123: The refund was recorded.")).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("saves an exception only with a reason, and names who carries the shipping", async () => {
    view([item()], "ar");
    // by the settings the buyer carries it, so nobody is asked
    expect(screen.queryByLabelText(/من يتحمل/)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /رد المبلغ بالكامل/ }));
    fireEvent.change(screen.getByLabelText(/من يتحمل/), { target: { value: "seller" } });
    expect(button("حفظ الاستثناء")).toBeDisabled();
    // the transfer cannot be recorded for the old amount while the choice is not saved
    expect(screen.queryByRole("button", { name: "تم تحويل المبلغ" })).toBeNull();
    expect(screen.getByText("احفظ الاستثناء قبل تحويل المبلغ.")).toBeInTheDocument();
    type("سبب الاستثناء", "وعد من المعرض");
    fireEvent.click(button("حفظ الاستثناء"));
    await waitFor(() => expect(exception).toHaveBeenCalledWith("f1", true, "seller", "وعد من المعرض"));
  });

  it("sends no bearer when it is the one of the settings", async () => {
    view([item()]);
    fireEvent.click(screen.getByRole("radio", { name: /Refund everything/ }));
    type("Reason for the exception", "Promised");
    fireEvent.click(button("Save the exception"));
    await waitFor(() => expect(exception).toHaveBeenCalledWith("f1", true, null, "Promised"));
  });

  it("cannot take back a full refund, and shows the refusal of the database", async () => {
    exception.mockResolvedValue({ ok: false, code: "refund_already_sent" });
    view([item({ deducted_egp: 0, refund_egp: 1000, send_egp: 1000, exception: { open: true, full: true, bearer: "aladdin", reason: "Promised", rule, all: { refund_egp: 1000, borne_egp: 110 } } })]);
    expect(screen.getByRole("radio", { name: /As the settings say/ })).toBeDisabled();
    expect(screen.getByText("Exception for this order: Promised")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Who carries/), { target: { value: "seller" } });
    type("Reason for the exception", "Their mistake");
    fireEvent.click(button("Save the exception"));
    expect(await screen.findByRole("alert")).toHaveTextContent("The money was already sent and cannot be changed.");
  });

  it("offers no exception once the money is sent", () => {
    view([item({ exception: { ...item().exception!, open: false } })]);
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("closes a refund of nothing without a transfer number", async () => {
    view([item({ refund_egp: 0, send_egp: 0, deducted_egp: 1000 })]);
    expect(screen.queryByLabelText("Refund transaction number")).toBeNull();
    fireEvent.click(button("Close without a transfer"));
    await waitFor(() => expect(send).toHaveBeenCalledWith("f1", null));
  });

  it("waits for the showroom when the rest is its cash to send", () => {
    view([item({ seller_sends: true, seller_cash_egp: 700, send_egp: 190, reference: "IPN-9" })]);
    expect(screen.getByText(/waiting for the showroom to send the buyer .*700/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "I sent the money" })).toBeNull();
  });

  it("does not wait for cash the showroom owes Aladdin", () => {
    view([item({ seller_cash_egp: 890 })]);
    expect(screen.getByText(/owes Aladdin .*890/)).toBeInTheDocument();
    expect(screen.getByLabelText("Refund transaction number")).toBeInTheDocument();
  });
});

it("says so when nothing is owed", () => {
  view([], "ar");
  expect(screen.getByText("لا توجد مبالغ للرد")).toBeInTheDocument();
});
