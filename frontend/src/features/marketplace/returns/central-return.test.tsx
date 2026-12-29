import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithI18n } from "@/test/render";
import type { Eligibility, MoneyReason, ReturnDocument, ReturnMoney } from "./contract";
import { returnStateText } from "./copy";
import { ReturnActions } from "./return-actions";
import { ReturnRequest } from "./return-request";
import { ReturnDetail } from "./return-view";

const create = vi.fn();
const quote = vi.fn();
const cashSent = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("./evidence-list", () => ({ EvidenceList: () => null }));
vi.mock("@/features/marketplace/orders/reason-panel", () => ({ ReasonPanel: () => null }));
vi.mock("./admin-decision-message", () => ({ AdminDecisionMessage: () => null }));
vi.mock("@/server/actions/marketplace-returns", () => ({
  createReturnAction: (...a: unknown[]) => create(...a),
  quoteRefundAction: (...a: unknown[]) => quote(...a),
  sendCashRefundAction: (...a: unknown[]) => cashSent(...a),
}));

const ORDER = "11111111-1111-4111-8111-111111111111";
const reason = (id: string, label: string, money: MoneyReason, claim: "general" | "defect" = "general") =>
  ({ id, label_ar: label, label_en: label, claim_type: claim, requires_evidence: false, transit_damage: false, shipping_payer: "seller" as const, money_reason: money });
const eligibility: Eligibility = {
  eligible: true,
  window: { general_ends_at: "2027-01-10T21:59:59Z", defect_ends_at: "2027-01-26T21:59:59Z", transit_ends_at: "2027-01-01T10:00:00Z" },
  active_return_id: null,
  lines: [{ item_id: "i1", name_ar: "ورق", name_en: "Wallpaper", sku: "W", variant_label: null, image_id: null, unit_price_egp: 100, quantity: 3, returnable_quantity: 2, non_returnable: false }],
  reasons: [reason("r-mind", "Changed my mind", "change_mind"), reason("r-late", "It arrived late", "late"), reason("r-defect", "Defective", "defect", "defect")],
};
const request = (initialKind: "return" | "exchange" = "return") =>
  renderWithI18n(<ReturnRequest orderId={ORDER} eligibility={eligibility} initialKind={initialKind} locale="en" now="2026-12-30T10:00:00Z" />, "en");
const pick = (name: RegExp) => fireEvent.click(screen.getByRole("radio", { name }));
const units = (n: string) => fireEvent.change(screen.getByRole("spinbutton", { name: /Wallpaper/ }), { target: { value: n } });

beforeEach(() => {
  [create, quote, cashSent].forEach((m) => m.mockReset());
  create.mockResolvedValue({ ok: true, return: { id: "ret-1" } });
  cashSent.mockResolvedValue({ ok: true });
});

describe("the return form of an order paid to Aladdin", () => {
  it("shows the exact refund for the chosen units before anything is sent", async () => {
    quote.mockResolvedValue({ ok: true, quote: { reason: "change_mind", paid_egp: 350, deducted_egp: 110, delivery_egp: 50, return_shipping_egp: 60, refund_egp: 240 } });
    request();
    pick(/Changed my mind/);
    expect(quote).not.toHaveBeenCalled();
    units("2");
    expect(await screen.findByText(/You get .*240.* back on your InstaPay account/)).toBeInTheDocument();
    expect(quote).toHaveBeenCalledWith(ORDER, [{ item_id: "i1", quantity: 2 }], "r-mind");
    expect(screen.getByText("Return shipping").nextSibling).toHaveTextContent("60");
    expect(create).not.toHaveBeenCalled();
  });

  it("drops the old amount as soon as the choice changes", async () => {
    quote.mockResolvedValueOnce({ ok: true, quote: { reason: "change_mind", paid_egp: 100, deducted_egp: 60, delivery_egp: 0, return_shipping_egp: 60, refund_egp: 40 } });
    quote.mockResolvedValueOnce({ ok: true, quote: { reason: "late", paid_egp: 100, deducted_egp: 0, delivery_egp: 0, return_shipping_egp: 0, refund_egp: 100 } });
    request();
    pick(/Changed my mind/);
    units("1");
    await screen.findByText(/You get .*40.* back/);
    pick(/It arrived late/);
    expect(screen.queryByText(/You get .*40.* back/)).toBeNull();
    expect(await screen.findByText(/You get .*100.* back/)).toBeInTheDocument();
  });

  it("offers an exchange for a fault only, and asks for a refund otherwise", async () => {
    request("exchange");
    pick(/Defective/);
    units("1");
    expect(screen.getByRole("radio", { name: /Exchange for/ })).toBeChecked();
    // no money comes back for an exchange, so no amount is asked for
    await new Promise((r) => setTimeout(r, 350));
    expect(quote).not.toHaveBeenCalled();
    quote.mockResolvedValue({ ok: false, code: "unexpected" });
    pick(/Changed my mind/);
    expect(screen.getByRole("radio", { name: /Exchange for/ })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Send the request" }));
    await waitFor(() => expect(create).toHaveBeenCalled());
    expect(create.mock.calls[0]![0]).toMatchObject({ kind: "return", reasonPresetId: "r-mind" });
  });
});

const money = (over: Partial<ReturnMoney> = {}): ReturnMoney => ({
  reason: "change_mind", carrier: "aladdin", paid_egp: 350, deducted_egp: 110, delivery_egp: 50, return_shipping_egp: 60, refund_egp: 240, due_at: "DUE", sent: [], ...over,
});
const doc = (over: Partial<ReturnDocument> = {}): ReturnDocument =>
  ({
    id: "r1", request_number: "RT-1", order_id: "o1", order_number: "MP-1", kind: "return", claim_type: "general", status: "received", remedy: "refund", viewer: "buyer", payment_method: "cod",
    seller: { name: "Showroom" }, reason: { label_ar: "", label_en: "Changed my mind", transit_damage: false }, buyer_note: null, partial_refund_egp: null, max_refund_egp: 240, money: money(),
    return_shipping_payer: "buyer", return_tracking: null, in_admin_queue: false, escalated_reason: null, decision: null, refund: null, items: [], evidence: [], events: [], actions: [],
    timestamps: { created_at: "2026-12-30T10:00:00Z", seller_due_at: "S", shipped_at: null, received_at: null, refund_due_at: "DUE", closed_at: null, escalated_at: null }, ...over,
  }) as ReturnDocument;
const say = (over: Partial<ReturnDocument>, role: "buyer" | "seller" | "admin") => returnStateText(doc(over), role, "en", (d) => d, (n) => `EGP ${n}`);

describe("the steps of a return paid to Aladdin", () => {
  it("says who collects the items", () => {
    expect(say({ status: "approved" }, "buyer")).toBe("Approved. Aladdin's courier will collect the items from you.");
    expect(say({ status: "approved", money: money({ carrier: "seller" }) }, "seller")).toContain("Collect the items from the buyer");
    expect(say({ status: "approved", money: money({ carrier: "pickup" }) }, "buyer")).toContain("Bring the items back");
  });

  it("promises the buyer Aladdin's transfer, then says it was sent", () => {
    expect(say({}, "buyer")).toBe("The showroom has the items. We send EGP 240 to your InstaPay account before DUE.");
    expect(say({ status: "refunded" }, "buyer")).toBe("We sent EGP 240 back to your InstaPay account.");
    expect(say({ status: "refunded", money: money({ refund_egp: 0 }) }, "buyer")).toContain("Nothing was left");
  });

  it("tells the showroom where the cash it holds goes", () => {
    const cash = { seller_cash_egp: 700, seller_cash_due_at: "CASH" };
    expect(say({ money: money({ ...cash, seller_sends: false }) }, "seller")).toContain("Send EGP 700 to Aladdin by InstaPay before CASH");
    expect(say({ money: money({ ...cash, seller_sends: true }) }, "seller")).toContain("Send EGP 700 to the buyer by InstaPay before CASH");
    expect(say({ money: money({ ...cash, seller_sends: true, seller_sent_at: "X" }) }, "seller")).toBe("Your part is done. Aladdin sends the buyer their money.");
    expect(say({ money: money() }, "seller")).toContain("Your part is done");
  });

  it("keeps the exchange as it was", () => {
    expect(say({ remedy: "exchange", money: { reason: "defect", carrier: "aladdin" } }, "seller")).toContain("hand over the replacement");
  });

  it("shows the sum and the transfer to the buyer", () => {
    renderWithI18n(<ReturnDetail doc={doc({ status: "refunded", money: money({ sent: [{ amount_egp: 240, reference: "IPN-5", at: "2026-12-31T10:00:00Z" }] }) })} role="buyer" locale="en" />, "en");
    expect(screen.getByText("Money back").nextSibling).toHaveTextContent("240");
    expect(screen.getByText("Transferred").nextSibling).toHaveTextContent("IPN-5");
  });

  it("records the showroom's transfer only with its number", async () => {
    renderWithI18n(<ReturnActions doc={doc({ actions: ["send_cash_refund"] })} role="seller" locale="en" />, "en");
    fireEvent.click(screen.getByRole("button", { name: "I sent the money to the buyer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Write the transfer number");
    expect(cashSent).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Transfer number/), { target: { value: "IPN-8" } });
    fireEvent.click(screen.getByRole("button", { name: "I sent the money to the buyer" }));
    await waitFor(() => expect(cashSent).toHaveBeenCalledWith("r1", "IPN-8"));
  });
});
